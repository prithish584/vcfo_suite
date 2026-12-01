import ExcelJS from 'exceljs';
import { monthLabel, short } from '../format';
import type { MisSnapshot, SalarySplit } from '../model';
import { salariesTable } from '../xlsx';
import { doughnutChart, lineChart } from './charts';
import { addCharts, type ChartPlacement } from './inject';
import { argb, hex, type ReportColor } from './palette';

/**
 * MIS — the Excel report for senior people (owner, 1 Dec 2026: design B, "one page" in the VCFO
 * design system). One sheet, "MIS", reads top to bottom: the title band, five KPI tiles with the
 * change against last month and a box for decisions, the "Revenue to profit" line and revenue by
 * service line as native Excel charts, the service lines and the top five clients with in-cell
 * bars, and the CFO notes. The numbers the charts point at sit in hidden columns (O to S) of the
 * same sheet, outside the print area, so every viewer shows one page (a hidden second sheet showed
 * up as its own page in some viewers). A manager's download adds "Salary detail" (one row per
 * person); nobody else ever gets per-person pay.
 *
 * Built from a published version's snapshot, so the file matches what was published and sent.
 */

export type ReportOptions = {
  /** Per-person salary split, only for the book's manager or an admin. */
  splits?: SalarySplit[] | null;
  lineName?: (id: string | null) => string;
};

const FONT = 'Roboto';
const MIS = 'MIS';
/** First hidden column for the chart numbers (O). */
const DATA_COL = 15;
const LAKH = 1e5;
const L = (n: number) => Math.round((n / LAKH) * 10) / 10;

type Fill = ExcelJS.Fill;
const fill = (c: ReportColor): Fill => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: argb(c) } });
const font = (size: number, color: ReportColor, bold = false): Partial<ExcelJS.Font> => ({ name: FONT, size, bold, color: { argb: argb(color) } });
const thin = (c: ReportColor): Partial<ExcelJS.Border> => ({ style: 'thin', color: { argb: argb(c) } });

/** The eight steps of the "Revenue to profit" line, as the dashboard draws them. */
function profitSteps(s: MisSnapshot['statement']) {
  const steps = [
    { label: 'Revenue', value: s.revenue, total: true },
    { label: 'Direct', value: s.revenue - s.direct, total: false },
    { label: 'Overheads', value: s.revenue - s.direct - s.directOverheads - s.corporateOverheads, total: false },
    { label: 'EBITDA', value: s.ebitda, total: true },
    { label: 'Other income', value: s.ebitda + s.otherIncome, total: false },
    { label: 'Dep + Int', value: s.ebitda + s.otherIncome - s.depreciation - s.interest, total: false },
    { label: 'Tax', value: s.pat, total: false },
    { label: 'PAT', value: s.pat, total: true },
  ];
  return steps.map((st) => ({ ...st, value: L(st.value) }));
}

function change(now: number, prev: number | null | undefined, kind: 'amount' | 'pct'): { text: string; tone: 'up' | 'down' | 'flat' } {
  if (prev === null || prev === undefined) return { text: 'No earlier month', tone: 'flat' };
  if (kind === 'pct') {
    const d = (now - prev) * 100;
    if (Math.abs(d) < 0.05) return { text: 'Same as last month', tone: 'flat' };
    return { text: `${d > 0 ? '▲' : '▼'} ${Math.abs(d).toFixed(1)} pts`, tone: d > 0 ? 'up' : 'down' };
  }
  if (!prev) return { text: 'No earlier figure', tone: 'flat' };
  const p = ((now - prev) / Math.abs(prev)) * 100;
  if (Math.abs(p) < 0.5) return { text: 'Same as last month', tone: 'flat' };
  return { text: `${p > 0 ? '▲' : '▼'} ${Math.abs(p).toFixed(0)}%`, tone: p > 0 ? 'up' : 'down' };
}

function previousMonth(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

function fileTitle(s: MisSnapshot) {
  return `${s.orgName.toUpperCase()} · MIS · ${monthLabel(s.month).replace('-', ' 20').toUpperCase()}`;
}

/** The workbook as cells (exceljs), plus where each chart goes; charts are added afterwards. */
export async function buildReport(s: MisSnapshot, opts: ReportOptions = {}): Promise<{ bytes: Uint8Array; charts: ChartPlacement[] }> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'VCFO Suite';
  const ws = wb.addWorksheet(MIS, {
    views: [{ showGridLines: false }],
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 } },
    properties: { defaultRowHeight: 18 },
  });
  ws.columns = Array.from({ length: 13 }, () => ({ width: 13 }));
  const st = s.statement;
  const k = s.kpis;
  const prevLabel = monthLabel(previousMonth(s.month));

  // Rows 1–2: the title band, on the brand wash the app's home card uses.
  ws.mergeCells('A1:I2');
  ws.mergeCells('J1:M2');
  const title = ws.getCell('A1');
  title.value = fileTitle(s);
  title.font = font(16, 'ink', true);
  title.alignment = { vertical: 'middle', indent: 1 };
  const sub = ws.getCell('J1');
  sub.value = `${monthLabel(s.month)} · ₹ lakh`;
  sub.font = font(10, 'brand-text', true);
  sub.alignment = { vertical: 'middle', horizontal: 'right', indent: 1 };
  for (let c = 1; c <= 13; c++) {
    for (const r of [1, 2]) ws.getCell(r, c).fill = fill('brand-soft');
    ws.getCell(2, c).border = { bottom: { style: 'medium', color: { argb: argb('brand') } } };
  }
  ws.getRow(1).height = 20;
  ws.getRow(2).height = 20;

  // Rows 4–6: five KPI tiles (two columns each) and the decisions box.
  const tiles: Array<{ label: string; value: string; ch: ReturnType<typeof change> }> = [
    { label: 'REVENUE', value: short(k.revenue), ch: change(k.revenue, k.previous?.revenue, 'amount') },
    { label: 'EBITDA', value: short(k.ebitda), ch: change(k.ebitda, k.previous?.ebitda, 'amount') },
    { label: 'EBITDA %', value: k.ebitdaPct === null ? '–' : `${(k.ebitdaPct * 100).toFixed(1)}%`, ch: change(k.ebitdaPct ?? 0, k.previous ? k.previous.ebitdaPct : null, 'pct') },
    { label: 'PAT', value: short(k.pat), ch: change(k.pat, k.previous?.pat, 'amount') },
    { label: 'CASH & BANK', value: short(k.cashClosing), ch: change(k.cashClosing, k.previous?.cashClosing, 'amount') },
  ];
  tiles.forEach((t, i) => {
    const c1 = 1 + i * 2;
    for (const r of [4, 5, 6]) ws.mergeCells(r, c1, r, c1 + 1);
    const [lab, val, chg] = [ws.getCell(4, c1), ws.getCell(5, c1), ws.getCell(6, c1)];
    lab.value = t.label;
    lab.font = font(8.5, 'ink-muted', true);
    val.value = t.value;
    val.font = font(15, 'ink', true);
    chg.value = t.ch.tone === 'flat' ? t.ch.text : `${t.ch.text} vs ${prevLabel}`;
    chg.font = font(8.5, t.ch.tone === 'up' ? 'positive' : t.ch.tone === 'down' ? 'danger' : 'ink-muted', true);
    for (const cell of [lab, val, chg]) cell.alignment = { vertical: 'middle', indent: 1 };
    for (let c = c1; c <= c1 + 1; c++) {
      ws.getCell(4, c).border = { top: { style: 'medium', color: { argb: argb('brand') } }, left: c === c1 ? thin('line') : undefined, right: c === c1 + 1 ? thin('line') : undefined };
      ws.getCell(5, c).border = { left: c === c1 ? thin('line') : undefined, right: c === c1 + 1 ? thin('line') : undefined };
      ws.getCell(6, c).border = { bottom: thin('line'), left: c === c1 ? thin('line') : undefined, right: c === c1 + 1 ? thin('line') : undefined };
    }
  });
  ws.getRow(5).height = 24;
  const decisions = s.notes.filter((n) => n.flag === 'needs_decision');
  ws.mergeCells('K4:M4');
  ws.mergeCells('K5:M6');
  const dHead = ws.getCell('K4');
  const dBody = ws.getCell('K5');
  const tone: ReportColor = decisions.length ? 'danger' : 'positive';
  dHead.value = decisions.length ? `${decisions.length} decision${decisions.length === 1 ? '' : 's'} needed` : 'No decisions needed';
  dHead.font = font(10, tone, true);
  dBody.value = decisions.length ? decisions[0].text : 'Nothing in the CFO notes needs a decision this month.';
  dBody.font = font(9, 'ink');
  dBody.alignment = { wrapText: true, vertical: 'top', indent: 1 };
  dHead.alignment = { vertical: 'middle', indent: 1 };
  for (let r = 4; r <= 6; r++) for (let c = 11; c <= 13; c++) ws.getCell(r, c).fill = fill(decisions.length ? 'danger-soft' : 'positive-soft');

  // The chart numbers, in hidden columns O–S of this sheet (the charts plot hidden cells).
  const C = { step: DATA_COL, running: DATA_COL + 1, line: DATA_COL + 3, revenue: DATA_COL + 4 };
  for (let c = DATA_COL; c <= DATA_COL + 4; c++) ws.getColumn(c).hidden = true;
  const steps = profitSteps(st);
  ws.getCell(1, C.step).value = 'Step';
  ws.getCell(1, C.running).value = 'Running (₹ lakh)';
  steps.forEach((p, i) => {
    ws.getCell(i + 2, C.step).value = p.label;
    ws.getCell(i + 2, C.running).value = p.value;
  });
  const lines = st.lines.filter((l) => l.revenue > 0);
  ws.getCell(1, C.line).value = 'Service line';
  ws.getCell(1, C.revenue).value = 'Revenue (₹ lakh)';
  lines.forEach((l, i) => {
    ws.getCell(i + 2, C.line).value = l.name;
    ws.getCell(i + 2, C.revenue).value = L(l.revenue);
  });

  const charts: ChartPlacement[] = [];
  const points = steps.map((p, i) => {
    const d = i === 0 ? 0 : p.value - steps[i - 1].value;
    const line = i === 0 ? undefined : Math.abs(d) < 0.05 ? hex('ink-muted') : d > 0 ? hex('positive-mid') : hex('danger-mid');
    return p.total ? { idx: i, line, marker: hex('brand'), hollow: true } : { idx: i, line, marker: line ?? hex('ink') };
  });
  charts.push({
    sheet: MIS,
    name: 'Revenue to profit',
    from: { col: 0, row: 7 },
    to: { col: 8, row: 18 },
    xml: lineChart({
      title: 'Revenue to profit (₹ lakh)',
      categories: steps.map((p) => p.label),
      categoriesRef: { sheet: MIS, col: C.step, firstRow: 2, lastRow: steps.length + 1 },
      series: [{ name: 'Running (₹ lakh)', values: steps.map((p) => p.value), valuesRef: { sheet: MIS, col: C.running, firstRow: 2, lastRow: steps.length + 1 }, color: hex('ink-muted'), points }],
      numFmt: '0.0',
      dataLabels: true,
      legend: false,
    }),
  });
  if (lines.length) {
    charts.push({
      sheet: MIS,
      name: 'Revenue by service line',
      from: { col: 8, row: 7 },
      to: { col: 13, row: 18 },
      xml: doughnutChart({
        title: 'Revenue by service line',
        categories: lines.map((l) => l.name),
        categoriesRef: { sheet: MIS, col: C.line, firstRow: 2, lastRow: lines.length + 1 },
        series: [{ name: 'Revenue (₹ lakh)', values: lines.map((l) => L(l.revenue)), valuesRef: { sheet: MIS, col: C.revenue, firstRow: 2, lastRow: lines.length + 1 } }],
        numFmt: '0.0',
      }),
    });
  }

  // Row 20 on: the service lines (left) and the top five clients (right), with in-cell bars.
  const head = (r: number, c1: number, c2: number, text: string, right = false) => {
    if (c2 > c1) ws.mergeCells(r, c1, r, c2);
    const cell = ws.getCell(r, c1);
    cell.value = text;
    cell.font = font(9.5, 'ink-2', true);
    cell.alignment = { vertical: 'middle', horizontal: right ? 'right' : 'left', indent: 1 };
    for (let c = c1; c <= c2; c++) {
      ws.getCell(r, c).fill = fill('surface-sunken');
      ws.getCell(r, c).border = { top: thin('line'), bottom: thin('line-strong') };
    }
  };
  const cellAt = (r: number, c1: number, c2: number, value: ExcelJS.CellValue, opts: { numFmt?: string; bold?: boolean; right?: boolean } = {}) => {
    if (c2 > c1) ws.mergeCells(r, c1, r, c2);
    const cell = ws.getCell(r, c1);
    cell.value = value;
    cell.font = font(10, 'ink', opts.bold);
    if (opts.numFmt) cell.numFmt = opts.numFmt;
    cell.alignment = { vertical: 'middle', horizontal: opts.right ? 'right' : 'left', indent: 1 };
    for (let c = c1; c <= c2; c++) ws.getCell(r, c).border = { bottom: thin('line') };
  };
  const top = 20;
  head(top, 1, 2, 'Service line');
  head(top, 3, 3, 'Revenue', true);
  head(top, 4, 4, 'Cost', true);
  head(top, 5, 5, 'EBITDA', true);
  head(top, 6, 6, 'EBITDA %', true);
  let r = top + 1;
  for (const l of lines) {
    cellAt(r, 1, 2, l.name);
    cellAt(r, 3, 3, L(l.revenue), { numFmt: '0.0', right: true });
    cellAt(r, 4, 4, L(l.direct + l.directOverheads + l.allocatedOverheads), { numFmt: '0.0', right: true });
    cellAt(r, 5, 5, L(l.ebitda), { numFmt: '0.0', right: true });
    cellAt(r, 6, 6, l.ebitdaPct, { numFmt: '0.0%', right: true });
    r++;
  }
  const firstLine = top + 1;
  const lastLine = r - 1;
  cellAt(r, 1, 2, 'Total', { bold: true });
  cellAt(r, 3, 3, L(st.revenue), { numFmt: '0.0', right: true, bold: true });
  cellAt(r, 4, 4, L(st.revenue - st.ebitda), { numFmt: '0.0', right: true, bold: true });
  cellAt(r, 5, 5, L(st.ebitda), { numFmt: '0.0', right: true, bold: true });
  cellAt(r, 6, 6, st.ebitdaPct, { numFmt: '0.0%', right: true, bold: true });
  for (let c = 1; c <= 6; c++) ws.getCell(r, c).border = { top: { style: 'thin', color: { argb: argb('ink') } }, bottom: thin('line') };
  const linesEnd = r;
  if (lastLine >= firstLine) {
    ws.addConditionalFormatting({
      ref: `F${firstLine}:F${lastLine}`,
      rules: [{ type: 'dataBar', priority: 1, gradient: true, cfvo: [{ type: 'num', value: 0 }, { type: 'max' }], color: { argb: argb('data-1') } } as unknown as ExcelJS.ConditionalFormattingRule],
    });
  }

  const customers = (s.salary?.customers ?? []).filter((c) => c.kind === 'customer').slice(0, 5);
  if (customers.length) {
    head(top, 8, 10, 'Top 5 clients by staff cost');
    head(top, 11, 11, 'Hours', true);
    head(top, 12, 13, 'Staff cost', true);
    customers.forEach((c, i) => {
      cellAt(top + 1 + i, 8, 10, c.customer);
      cellAt(top + 1 + i, 11, 11, Math.round(c.hours), { numFmt: '#,##0', right: true });
      cellAt(top + 1 + i, 12, 13, L(c.cost), { numFmt: '0.0', right: true });
    });
    ws.addConditionalFormatting({
      ref: `L${top + 1}:L${top + customers.length}`,
      rules: [{ type: 'dataBar', priority: 2, gradient: true, cfvo: [{ type: 'num', value: 0 }, { type: 'max' }], color: { argb: argb('brand') } } as unknown as ExcelJS.ConditionalFormattingRule],
    });
  }

  // The CFO notes: decisions first, at most five.
  const notes = [...decisions, ...s.notes.filter((n) => n.flag !== 'needs_decision')].slice(0, 5);
  let nr = Math.max(linesEnd, top + customers.length) + 2;
  ws.mergeCells(nr, 1, nr, 13);
  const nh = ws.getCell(nr, 1);
  nh.value = 'CFO notes';
  nh.font = font(11, 'ink', true);
  for (let c = 1; c <= 13; c++) ws.getCell(nr, c).border = { bottom: { style: 'medium', color: { argb: argb('brand') } } };
  nr++;
  if (!notes.length) {
    ws.mergeCells(nr, 1, nr, 13);
    ws.getCell(nr, 1).value = 'No CFO notes were accepted for this month.';
    ws.getCell(nr, 1).font = font(10, 'ink-muted');
  }
  for (const n of notes) {
    ws.mergeCells(nr, 1, nr, 2);
    ws.mergeCells(nr, 3, nr, 13);
    const tag = ws.getCell(nr, 1);
    tag.value = `${n.flag === 'needs_decision' ? 'DECISION' : 'INFO'} · ${n.category.toUpperCase()}`;
    tag.font = font(8.5, n.flag === 'needs_decision' ? 'danger' : 'brand-text', true);
    tag.alignment = { vertical: 'top', indent: 1 };
    const text = ws.getCell(nr, 3);
    text.value = n.text;
    text.font = font(10, 'ink');
    text.alignment = { wrapText: true, vertical: 'top' };
    ws.getRow(nr).height = Math.max(18, Math.ceil(n.text.length / 120) * 15);
    for (let c = 1; c <= 13; c++) ws.getCell(nr, c).border = { bottom: thin('line-soft') };
    nr++;
  }
  ws.getCell(nr + 1, 1).value = `From the published MIS in VCFO Suite · ${s.periodText ?? monthLabel(s.month)}`;
  ws.getCell(nr + 1, 1).font = font(8.5, 'ink-muted');
  ws.pageSetup.printArea = `A1:M${nr + 1}`;

  // Salary detail: the manager's download only.
  if (opts.splits && opts.splits.length) {
    const t = salariesTable(opts.splits, opts.lineName ?? (() => '–'), s.month);
    const sd = wb.addWorksheet('Salary detail', { views: [{ state: 'frozen', ySplit: 1 }] });
    sd.addRow(t.columns).eachCell((c) => {
      c.font = font(10, 'ink-2', true);
      c.fill = fill('surface-sunken');
      c.border = { bottom: thin('line-strong') };
    });
    for (const row of t.rows) sd.addRow(row.map((v) => (v === null ? '' : v))).eachCell((c) => (c.font = font(10, 'ink')));
    sd.columns.forEach((c, i) => (c.width = i === 0 ? 26 : 14));
  }

  wb.views = [{ x: 0, y: 0, width: 20000, height: 12000, firstSheet: 0, activeTab: 0, visibility: 'visible' }];
  return { bytes: new Uint8Array(await wb.xlsx.writeBuffer()), charts };
}

/** The finished report: the cells, then the native charts added to the package. */
export async function misReportWorkbook(s: MisSnapshot, opts: ReportOptions = {}): Promise<Uint8Array> {
  const { bytes, charts } = await buildReport(s, opts);
  return addCharts(bytes, charts);
}

export function reportFileName(s: MisSnapshot): string {
  return `MIS Report ${s.orgName.replace(/[\\/:*?"<>|]+/g, ' ').trim()} ${monthLabel(s.month)}.xlsx`;
}
