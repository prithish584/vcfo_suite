import ExcelJS from 'exceljs';
import { exact, monthLabel, monthLong } from '../format';
import { paise, type MisSnapshot, type SalarySplit } from '../model';
import { clientView, lineView, orgView, sectionViews, type SectionModel, type TableRow } from '../section-views';
import { DEFAULT_VIEWS, SECTION_KEYS, SECTION_TITLES, VIEW_OPTIONS, type MisSectionKey, type MisViews } from '../views';
import { salariesTable } from '../xlsx';
import { barChart, CHART_COLORS, doughnutChart, lineChart, type CellRange, type ChartSeries } from './charts';
import { addCharts, type ChartPlacement } from './inject';
import { argb, hex, type ReportColor } from './palette';

/**
 * MIS — the Excel report for senior people, laid out as the dashboard (owner, 2 Dec 2026). The
 * first sheet, "MIS", reads top to bottom as the title band, five KPI tiles with the change against
 * last month and a box for decisions, then the three sections (Organisation, Client and Service
 * line level), each in the view chosen on screen: a native Excel chart beside that view's table
 * with this month and YTD. Then the CFO notes.
 *
 * Three more sheets, "Organisation", "Clients" and "Service lines", hold the tables of all four
 * views of each section, so a reader can see every view without the app. A manager's download adds
 * "Salary detail" (one row per person); nobody else ever gets per-person pay.
 *
 * Every amount is the exact figure in rupees and paise, never rounded to lakhs (owner: "I want to
 * show the exact number everywhere"), with Indian digit grouping from `moneyFormat`. The figures
 * come from `../section-views.ts`, so the page, the PDF and this file show the same numbers.
 *
 * The numbers the charts point at sit in hidden columns of the MIS sheet, outside the print area.
 *
 * Built from a published version's snapshot, so the file matches what was published and sent.
 */

export type ReportOptions = {
  /** Per-person salary split, only for the book's manager or an admin. */
  splits?: SalarySplit[] | null;
  lineName?: (id: string | null) => string;
  /** The view of each section, as chosen on screen; defaults to `DEFAULT_VIEWS`. */
  views?: MisViews;
  /** A line about the version, such as "Version 3 · published 1 Dec 2026", shown in the title band. */
  version?: string | null;
};

const FONT = 'Roboto';
const MIS = 'MIS';
/** The last visible column (O): tables run from I to O, up to seven columns. */
const LAST = 15;
/** First hidden column for the chart numbers (Q); three columns per section. */
const DATA_COL = 17;
/** How many rows a section's chart takes. */
const CHART_ROWS = 16;
/** Where the right-hand tables start (column I). */
const T = 9;

/**
 * Indian grouping as a number format, exact to the paisa: 45,26,384.37 and 5,24,16,884.00.
 *
 * Excel and LibreOffice have no Indian grouping of their own, so the commas are literal and the
 * format picks the pattern by size. A positive amount gets one format with two size conditions,
 * which keeps working when someone types a new figure into the cell. A negative amount gets a
 * plain one-section format for its own size instead, because a one-section format is the only
 * kind where both programs are certain to write the minus sign. `prefix` is literal text before
 * the digits, such as ₹ or a plus sign.
 */
export function moneyFormat(v: number, prefix = ''): string {
  const p = prefix ? `"${prefix}"` : '';
  const a = Math.abs(paise(v));
  if (v >= 0 || a === 0) return `[>=10000000]${p}##\\,##\\,##\\,##0.00;[>=100000]${p}##\\,##\\,##0.00;${p}#,##0.00`;
  if (a >= 1e7) return `${p}##\\,##\\,##\\,##0.00`;
  if (a >= 1e5) return `${p}##\\,##\\,##0.00`;
  return `${p}#,##0.00`;
}

/** The value axis of a chart: whole rupees in Indian grouping, or plain grouping when the axis goes below zero. */
const axisFormat = (values: number[]) => (values.some((v) => v < 0) ? '#,##0' : '[>=10000000]##\\,##\\,##\\,##0;[>=100000]##\\,##\\,##0;#,##0');
const PCT = '0.00%';
const HOURS = '#,##0.00';

type Fill = ExcelJS.Fill;
const fill = (c: ReportColor): Fill => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: argb(c) } });
const font = (size: number, color: ReportColor, bold = false): Partial<ExcelJS.Font> => ({ name: FONT, size, bold, color: { argb: argb(color) } });
const thin = (c: ReportColor): Partial<ExcelJS.Border> => ({ style: 'thin', color: { argb: argb(c) } });

type Tone = 'up' | 'down' | 'flat';

/** The KPI tile's change line: the exact amount and the share it moved, or points for a percentage. */
function change(now: number, prev: number | null | undefined, kind: 'amount' | 'pct'): { text: string; tone: Tone } {
  if (prev === null || prev === undefined) return { text: 'No earlier month', tone: 'flat' };
  if (kind === 'pct') {
    const d = (now - prev) * 100;
    if (Math.abs(d) < 0.005) return { text: 'Same as last month', tone: 'flat' };
    return { text: `${d > 0 ? '▲' : '▼'} ${Math.abs(d).toFixed(2)} pts`, tone: d > 0 ? 'up' : 'down' };
  }
  const d = paise(now - prev);
  if (Math.round(d * 100) === 0) return { text: 'Same as last month', tone: 'flat' };
  const share = prev ? ` (${Math.abs((d / Math.abs(prev)) * 100).toFixed(2)}%)` : '';
  return { text: `${d > 0 ? '▲' : '▼'} ${exact(Math.abs(d))}${share}`, tone: d > 0 ? 'up' : 'down' };
}

function previousMonth(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

/**
 * The crypto line's look: each segment green where the line rises, red where it falls and grey
 * where it stays level; running totals get a hollow brand marker.
 */
function cryptoPoints(values: number[], totals: boolean[] = []): NonNullable<ChartSeries['points']> {
  return values.map((v, i) => {
    const d = i === 0 ? 0 : v - values[i - 1];
    const line = i === 0 ? undefined : Math.abs(d) < 0.005 ? hex('ink-muted') : d > 0 ? hex('positive-mid') : hex('danger-mid');
    return totals[i] ? { idx: i, line, marker: hex('brand'), hollow: true } : { idx: i, line, marker: line ?? hex('ink') };
  });
}

/** The figures one section's chart plots: label, first value, and a second for paired bars. */
type ChartData = { labels: string[]; a: number[]; b?: number[] };

function chartData(m: SectionModel): ChartData {
  const c = m.chart;
  if (c.kind === 'line') {
    let level = 0;
    const a = c.steps.map((st) => (level = st.kind === 'total' ? st.value : level + st.value));
    return { labels: c.steps.map((st) => st.label), a };
  }
  if (c.kind === 'pair') return { labels: c.items.map((i) => i.label), a: c.items.map((i) => i.a), b: c.items.map((i) => i.b) };
  const items = c.kind === 'donut' ? c.items.filter((i) => i.value > 0.5) : c.items;
  return { labels: items.map((i) => i.label), a: items.map((i) => i.value) };
}

/** The chart XML for one section's view. Labels show the exact amounts (or percentages). */
function chartXml(m: SectionModel, d: ChartData, cats: CellRange, vals: CellRange, vals2: CellRange): string {
  const c = m.chart;
  const pctChart = c.kind === 'bar' && c.format === 'pct';
  const numFmt = pctChart ? '0.00%' : moneyFormat(0);
  const axisNumFmt = pctChart ? '0%' : axisFormat([...d.a, ...(d.b ?? [])]);
  const labelNumFmts = pctChart ? [] : d.a.flatMap((v, idx) => (v < 0 ? [{ idx, fmt: moneyFormat(v) }] : []));
  const base = { name: m.chartTitle, values: d.a, valuesRef: vals, labelNumFmts };
  if (c.kind === 'donut') return doughnutChart({ title: m.chartTitle, categories: d.labels, categoriesRef: cats, series: [base], numFmt, valueLabels: true });
  if (c.kind === 'line') {
    return lineChart({
      title: m.chartTitle,
      categories: d.labels,
      categoriesRef: cats,
      series: [{ ...base, color: hex('ink-muted'), points: cryptoPoints(d.a, c.steps.map((st) => st.kind === 'total')) }],
      numFmt,
      axisNumFmt,
      dataLabels: true,
      legend: false,
    });
  }
  if (c.kind === 'pair') {
    return barChart({
      title: m.chartTitle,
      dir: 'col',
      categories: d.labels,
      categoriesRef: cats,
      series: [
        { ...base, name: c.aLabel, color: hex('data-3') },
        { name: c.bLabel, values: d.b ?? [], valuesRef: vals2, color: hex('ink-muted'), labelNumFmts: (d.b ?? []).flatMap((v, idx) => (v < 0 ? [{ idx, fmt: moneyFormat(v) }] : [])) },
      ],
      numFmt,
      axisNumFmt,
      dataLabels: true,
      legend: true,
    });
  }
  return barChart({
    title: m.chartTitle,
    dir: 'bar',
    topDown: true,
    categories: d.labels,
    categoriesRef: cats,
    series: [{ ...base, color: hex('data-1'), points: d.a.map((v, idx) => ({ idx, fill: v < 0 ? hex('danger-mid') : CHART_COLORS[idx % CHART_COLORS.length] })) }],
    numFmt,
    axisNumFmt,
    dataLabels: true,
    legend: false,
  });
}

/**
 * Writes one view's table at (`row`, `col`): the heading row, the rows, and the note under it.
 * Returns the next free row. Used on the MIS sheet (beside the chart) and on the section sheets.
 */
function writeTable(ws: ExcelJS.Worksheet, row: number, col: number, m: SectionModel): number {
  const cell = (r: number, c: number) => ws.getCell(r, c);
  m.head.forEach((h, i) => {
    const x = cell(row, col + i);
    x.value = h;
    x.font = font(9.5, 'ink-2', true);
    x.fill = fill('surface-sunken');
    x.border = { top: thin('line'), bottom: thin('line-strong') };
    x.alignment = { vertical: 'middle', horizontal: i ? 'right' : 'left', indent: 1, wrapText: true };
  });
  ws.getRow(row).height = 28;
  let r = row + 1;
  const write = (tr: TableRow) => {
    const bold = tr.kind === 'total' || tr.kind === 'subtotal';
    tr.cells.forEach((c, i) => {
      const x = cell(r, col + i);
      const colour: ReportColor = tr.kind === 'rest' ? 'ink-2' : 'ink';
      if (c.format === 'text' || c.value === null || typeof c.value === 'string') {
        x.value = c.format === 'text' ? String(c.value ?? '') : '–';
        x.font = font(10, c.format === 'text' ? colour : 'ink-muted', bold);
        x.alignment = { vertical: 'middle', horizontal: c.format === 'text' ? 'left' : 'right', indent: 1, wrapText: i === 0 };
      } else {
        const v = c.format === 'money' ? paise(c.value) : c.value;
        x.value = v;
        x.numFmt = c.format === 'pct' ? PCT : c.format === 'hours' ? HOURS : moneyFormat(v);
        x.font = font(10, v < 0 && c.format === 'money' ? 'danger' : colour, bold);
        x.alignment = { vertical: 'middle', horizontal: 'right', indent: 1 };
      }
      if (tr.kind === 'total') x.fill = fill('highlight-soft');
      if (tr.kind === 'subtotal') x.fill = fill('surface-sunken');
      x.border = tr.kind === 'total' ? { top: { style: 'thin', color: { argb: argb('highlight') } }, bottom: thin('line') } : { bottom: thin('line') };
    });
    r++;
  };
  for (const tr of m.rows) write(tr);
  if (m.note) {
    ws.mergeCells(r, col, r, col + Math.max(m.head.length, 1) - 1);
    const x = cell(r, col);
    x.value = m.note;
    x.font = font(8.5, 'ink-muted');
    x.alignment = { wrapText: true, vertical: 'top', indent: 1 };
    ws.getRow(r).height = Math.max(18, Math.ceil(m.note.length / 110) * 13);
    r++;
  }
  return r;
}

/** The workbook as cells (exceljs), plus where each chart goes; charts are added afterwards. */
export async function buildReport(s: MisSnapshot, opts: ReportOptions = {}): Promise<{ bytes: Uint8Array; charts: ChartPlacement[] }> {
  const views = { ...DEFAULT_VIEWS, ...(opts.views ?? {}) };
  const wb = new ExcelJS.Workbook();
  wb.creator = 'VCFO Suite';
  const ws = wb.addWorksheet(MIS, {
    views: [{ showGridLines: false }],
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9, margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 } },
    properties: { defaultRowHeight: 18 },
  });
  // A to H hold the charts, I the table's names and J to M its amounts (wide enough for crores).
  ws.columns = Array.from({ length: LAST }, (_, i) => ({ width: i < 8 ? 12 : i === 8 ? 30 : 17 }));
  const k = s.kpis;
  const prevLabel = monthLabel(previousMonth(s.month));

  // Cell helpers.
  const put = (r: number, c1: number, c2: number, value: ExcelJS.CellValue, o: { numFmt?: string; bold?: boolean; right?: boolean; color?: ReportColor; size?: number } = {}) => {
    if (c2 > c1) ws.mergeCells(r, c1, r, c2);
    const cell = ws.getCell(r, c1);
    cell.value = value;
    cell.font = font(o.size ?? 10, o.color ?? 'ink', o.bold);
    if (o.numFmt) cell.numFmt = o.numFmt;
    cell.alignment = { vertical: 'middle', horizontal: o.right ? 'right' : 'left', indent: 1 };
    return cell;
  };
  // Rows 1–2: the title band, on the brand wash the app's home card uses.
  put(1, 1, 8, s.orgName, { size: 16, bold: true });
  put(2, 1, 8, `MIS · ${monthLong(s.month)}`, { size: 11, bold: true, color: 'brand-text' });
  put(1, 9, LAST, opts.version ?? '', { size: 9.5, color: 'ink-2', right: true });
  put(2, 9, LAST, 'Amounts in ₹, exact to the paisa', { size: 9, color: 'ink-muted', right: true });
  for (let c = 1; c <= LAST; c++) {
    for (const r of [1, 2]) ws.getCell(r, c).fill = fill('brand-soft');
    ws.getCell(2, c).border = { bottom: { style: 'medium', color: { argb: argb('brand') } } };
  }
  ws.getRow(1).height = 24;
  ws.getRow(2).height = 20;

  // Rows 4–6: five KPI tiles and the decisions box.
  const tiles: Array<{ label: string; value: number | null; pct?: boolean; ch: ReturnType<typeof change>; span: [number, number] }> = [
    { label: 'REVENUE', value: k.revenue, ch: change(k.revenue, k.previous?.revenue, 'amount'), span: [1, 2] },
    { label: 'EBITDA', value: k.ebitda, ch: change(k.ebitda, k.previous?.ebitda, 'amount'), span: [3, 4] },
    { label: 'EBITDA %', value: k.ebitdaPct, pct: true, ch: change(k.ebitdaPct ?? 0, k.previous ? k.previous.ebitdaPct : null, 'pct'), span: [5, 6] },
    { label: 'PAT', value: k.pat, ch: change(k.pat, k.previous?.pat, 'amount'), span: [7, 8] },
    { label: 'CASH & BANK', value: k.cashClosing, ch: change(k.cashClosing, k.previous?.cashClosing, 'amount'), span: [9, 9] },
  ];
  for (const t of tiles) {
    const [c1, c2] = t.span;
    put(4, c1, c2, t.label, { size: 8.5, bold: true, color: 'ink-muted' });
    if (t.value === null) put(5, c1, c2, '–', { size: 15, bold: true });
    else put(5, c1, c2, t.pct ? t.value : paise(t.value), { size: 15, bold: true, numFmt: t.pct ? PCT : moneyFormat(t.value, '₹') });
    const chg = put(6, c1, c2, t.ch.tone === 'flat' ? t.ch.text : `${t.ch.text} vs ${prevLabel}`, { size: 8.5, bold: true, color: t.ch.tone === 'up' ? 'positive' : t.ch.tone === 'down' ? 'danger' : 'ink-muted' });
    chg.alignment = { vertical: 'middle', indent: 1, wrapText: true };
    for (let c = c1; c <= c2; c++) {
      const side = { left: c === c1 ? thin('line') : undefined, right: c === c2 ? thin('line') : undefined };
      ws.getCell(4, c).border = { top: { style: 'medium', color: { argb: argb('brand') } }, ...side };
      ws.getCell(5, c).border = side;
      ws.getCell(6, c).border = { bottom: thin('line'), ...side };
    }
  }
  ws.getRow(5).height = 26;
  ws.getRow(6).height = 26;
  const decisions = s.notes.filter((n) => n.flag === 'needs_decision');
  const tone: ReportColor = decisions.length ? 'danger' : 'positive';
  put(4, 10, LAST, decisions.length ? `${decisions.length} decision${decisions.length === 1 ? '' : 's'} needed` : 'No decisions needed', { bold: true, color: tone });
  ws.mergeCells(5, 10, 6, LAST);
  const dBody = ws.getCell(5, 10);
  dBody.value = decisions.length ? decisions[0].text : 'Nothing in the CFO notes needs a decision this month.';
  dBody.font = font(9, 'ink');
  dBody.alignment = { wrapText: true, vertical: 'top', indent: 1 };
  for (let r = 4; r <= 6; r++) for (let c = 10; c <= LAST; c++) ws.getCell(r, c).fill = fill(decisions.length ? 'danger-soft' : 'positive-soft');

  // The chart numbers, in hidden columns of this sheet (the charts plot hidden cells).
  for (let c = DATA_COL; c < DATA_COL + 9; c++) ws.getColumn(c).hidden = true;
  const writeData = (slot: number, head: string, d: ChartData): { cats: CellRange; vals: CellRange; vals2: CellRange } => {
    const lc = DATA_COL + slot * 3;
    ws.getCell(1, lc).value = head;
    ws.getCell(1, lc + 1).value = 'Value';
    ws.getCell(1, lc + 2).value = 'Second value';
    d.labels.forEach((label, i) => {
      ws.getCell(i + 2, lc).value = label;
      ws.getCell(i + 2, lc + 1).value = paise(d.a[i]);
      if (d.b) ws.getCell(i + 2, lc + 2).value = paise(d.b[i]);
    });
    const last = Math.max(d.labels.length + 1, 2);
    return {
      cats: { sheet: MIS, col: lc, firstRow: 2, lastRow: last },
      vals: { sheet: MIS, col: lc + 1, firstRow: 2, lastRow: last },
      vals2: { sheet: MIS, col: lc + 2, firstRow: 2, lastRow: last },
    };
  };

  const charts: ChartPlacement[] = [];
  /**
   * A section's heading row: the name on the left, the view on the right. With `newPage` a
   * printout starts the section on a new page, so a chart is never cut in two.
   */
  const sectionHead = (r: number, title: string, view?: string, newPage = false) => {
    if (newPage) ws.getRow(r - 1).addPageBreak();
    put(r, 1, 8, title, { size: 12, bold: true });
    if (view) put(r, 9, LAST, `Chart view: ${view}`, { size: 9, bold: true, color: 'brand-text', right: true });
    for (let c = 1; c <= LAST; c++) ws.getCell(r, c).border = { bottom: { style: 'medium', color: { argb: argb('brand') } } };
    ws.getRow(r).height = 22;
  };

  // The three sections, each in the view chosen on screen.
  let r = 8;
  sectionViews(s, views).forEach((m, slot) => {
    sectionHead(r, m.title, m.viewLabel, slot > 0);
    const body = r + 2;
    if (m.empty) {
      put(body, 1, LAST, m.empty, { color: 'ink-muted' });
      r = body + 3;
      return;
    }
    const d = chartData(m);
    if (d.labels.length) {
      const ref = writeData(slot, m.title, d);
      // Column H is 12 characters (about 850,000 EMU) wide; the chart stops just short of column I.
      charts.push({ sheet: MIS, name: m.title, from: { col: 0, row: body - 1 }, to: { col: 7, colOff: 760000, row: body - 1 + CHART_ROWS }, xml: chartXml(m, d, ref.cats, ref.vals, ref.vals2) });
    } else put(body, 1, 8, 'Nothing to chart this month.', { color: 'ink-muted' });
    put(body - 1, T, LAST, m.tableTitle, { size: 10, bold: true });
    const end = writeTable(ws, body, T, m);
    r = Math.max(body + CHART_ROWS, end) + 2;
  });

  // The CFO notes: decisions first, at most five.
  const notes = [...decisions, ...s.notes.filter((n) => n.flag !== 'needs_decision')].slice(0, 5);
  let nr = r;
  sectionHead(nr, 'CFO notes');
  nr++;
  if (!notes.length) {
    put(nr, 1, LAST, 'No CFO notes were accepted for this month.', { color: 'ink-muted' });
    nr++;
  }
  for (const n of notes) {
    const tag = put(nr, 1, 2, `${n.flag === 'needs_decision' ? 'DECISION' : 'INFO'} · ${n.category.toUpperCase()}`, { size: 8.5, bold: true, color: n.flag === 'needs_decision' ? 'danger' : 'brand-text' });
    tag.alignment = { vertical: 'top', indent: 1 };
    ws.mergeCells(nr, 3, nr, LAST);
    const text = ws.getCell(nr, 3);
    text.value = n.text;
    text.font = font(10, 'ink');
    text.alignment = { wrapText: true, vertical: 'top' };
    ws.getRow(nr).height = Math.max(18, Math.ceil(n.text.length / 140) * 15);
    for (let c = 1; c <= LAST; c++) ws.getCell(nr, c).border = { bottom: thin('line-soft') };
    nr++;
  }
  put(nr + 1, 1, LAST, `From the published MIS in VCFO Suite · ${s.periodText ?? monthLabel(s.month)}`, { size: 8.5, color: 'ink-muted' });
  ws.pageSetup.printArea = `A1:O${nr + 1}`;

  // One sheet per section with the tables of all four views, so every view can be read in Excel.
  const sheetNames: Record<MisSectionKey, string> = { org: 'Organisation', clients: 'Clients', lines: 'Service lines' };
  const build = { org: orgView, clients: clientView, lines: lineView } as const;
  for (const key of SECTION_KEYS) {
    const sh = wb.addWorksheet(sheetNames[key], { views: [{ showGridLines: false }], pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 } });
    sh.columns = [{ width: 34 }, ...Array.from({ length: 6 }, () => ({ width: 19 }))];
    const t = sh.getCell(1, 1);
    t.value = `${s.orgName} · ${SECTION_TITLES[key]} · ${monthLong(s.month)}`;
    t.font = font(14, 'ink', true);
    let row = 3;
    for (const o of VIEW_OPTIONS[key] as Array<{ key: string; label: string }>) {
      const m = (build[key] as (snap: MisSnapshot, v: string) => SectionModel)(s, o.key);
      const h = sh.getCell(row, 1);
      h.value = `${o.label} · ${m.tableTitle}`;
      h.font = font(11.5, 'brand-text', true);
      row++;
      if (m.empty) {
        sh.getCell(row, 1).value = m.empty;
        sh.getCell(row, 1).font = font(10, 'ink-muted');
        row += 2;
        continue;
      }
      row = writeTable(sh, row, 1, m) + 2;
    }
  }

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
