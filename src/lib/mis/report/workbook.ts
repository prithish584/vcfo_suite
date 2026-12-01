import ExcelJS from 'exceljs';
import { exact, monthLabel, monthLong } from '../format';
import { paise, type MisSnapshot, type SalarySplit } from '../model';
import { clientItems, clientRows, hasClientRevenue, lineItems, lineSplit, orgBars, orgLevels, orgSlices, orgStatementRows, orgSteps, type ChartItem } from '../sections';
import { chartKindLabel, DEFAULT_VIEWS, type MisChartKind, type MisViews } from '../views';
import { salariesTable } from '../xlsx';
import { barChart, doughnutChart, lineChart, type CellRange, type ChartSeries } from './charts';
import { addCharts, type ChartPlacement } from './inject';
import { argb, hex, type ReportColor } from './palette';

/**
 * MIS — the Excel report for senior people. It follows the dashboard's three sections (owner,
 * 1 Dec 2026): one sheet, "MIS", reads top to bottom as the title band, five KPI tiles with the
 * change against last month and a box for decisions, then
 *
 *  1. Organisation level: a chart beside the P&L (this month, last month, change);
 *  2. Client level revenue (client level cost when the month has no sales file): a chart beside
 *     every client's revenue, hours, staff cost and margin;
 *  3. Service line revenue: a chart beside each line's revenue, cost and EBITDA;
 *
 * and the CFO notes. Each section is drawn in the chart kind the viewer chose on screen
 * (`MisViews`: a bar graph, a donut chart or the crypto line), as a native Excel chart.
 *
 * Every amount is the exact figure in rupees and paise, never rounded to lakhs (owner: "I want to
 * show the exact number everywhere"), with Indian digit grouping from `moneyFormat`. The figures
 * come from `../sections.ts`, so the page, the PDF and this file show the same numbers.
 *
 * The numbers the charts point at sit in hidden columns (O to T) of the same sheet, outside the
 * print area, so every viewer shows one sheet (a hidden second sheet showed up as its own page in
 * some viewers). A manager's download adds "Salary detail" (one row per person); nobody else ever
 * gets per-person pay.
 *
 * Built from a published version's snapshot, so the file matches what was published and sent.
 */

export type ReportOptions = {
  /** Per-person salary split, only for the book's manager or an admin. */
  splits?: SalarySplit[] | null;
  lineName?: (id: string | null) => string;
  /** The chart kind for each section, as chosen on screen; defaults to `DEFAULT_VIEWS`. */
  views?: MisViews;
  /** A line about the version, such as "Version 3 · published 1 Dec 2026", shown in the title band. */
  version?: string | null;
};

const FONT = 'Roboto';
const MIS = 'MIS';
/** The last visible column (M). */
const LAST = 13;
/** First hidden column for the chart numbers (O). */
const DATA_COL = 15;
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

/** A change in rupees: a plus sign before a rise, the minus sign before a fall. */
const changeFormat = (v: number) => (paise(v) > 0 ? moneyFormat(v, '+') : moneyFormat(v));
/** The value axis of a chart: whole rupees in Indian grouping, or plain grouping when the axis goes below zero. */
const axisFormat = (values: number[]) => (values.some((v) => v < 0) ? '#,##0' : '[>=10000000]##\\,##\\,##\\,##0;[>=100000]##\\,##\\,##0;#,##0');
const PCT = '0.00%';
const PCT_CHANGE = '+0.00%;-0.00%;0.00%';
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

/** What one section's chart draws. */
type SectionChart = {
  title: string;
  seriesName: string;
  items: ChartItem[];
  cats: CellRange;
  vals: CellRange;
  /** `col` for upright columns, `bar` for horizontal bars (long client names read better). */
  barDir: 'col' | 'bar';
  barColor: string;
  /** One colour per bar, when the bars mean different things (the organisation's P&L). */
  barFills?: string[];
  /** Which points of the crypto line are running totals (Revenue, EBITDA, PAT), drawn as hollow markers. */
  totals?: boolean[];
};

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

/** The chart XML for one section in the chosen kind. Labels show the exact amounts. */
function chartXml(kind: MisChartKind, c: SectionChart): string {
  const values = c.items.map((i) => i.value);
  const categories = c.items.map((i) => i.label);
  const numFmt = moneyFormat(0);
  const axisNumFmt = axisFormat(values);
  const labelNumFmts = values.flatMap((v, idx) => (v < 0 ? [{ idx, fmt: moneyFormat(v) }] : []));
  const base = { name: c.seriesName, values, valuesRef: c.vals, labelNumFmts };
  if (kind === 'donut') {
    return doughnutChart({ title: c.title, categories, categoriesRef: c.cats, series: [base], numFmt, valueLabels: true });
  }
  if (kind === 'bar') {
    return barChart({
      title: c.title,
      dir: c.barDir,
      topDown: c.barDir === 'bar',
      categories,
      categoriesRef: c.cats,
      series: [{ ...base, color: c.barColor, points: c.barFills?.map((f, idx) => ({ idx, fill: f })) }],
      numFmt,
      axisNumFmt,
      dataLabels: true,
      legend: false,
    });
  }
  return lineChart({
    title: c.title,
    categories,
    categoriesRef: c.cats,
    series: [{ ...base, color: hex('ink-muted'), points: cryptoPoints(values, c.totals) }],
    numFmt,
    axisNumFmt,
    dataLabels: true,
    legend: false,
  });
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
  const st = s.statement;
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
  /** An amount cell: the exact value, or a dash when it is not known. */
  const money = (r: number, c: number, v: number | null | undefined, o: { bold?: boolean; signed?: boolean } = {}) => {
    if (v === null || v === undefined || !Number.isFinite(v)) return put(r, c, c, '–', { right: true, bold: o.bold, color: 'ink-muted' });
    const value = paise(v);
    return put(r, c, c, value, { numFmt: o.signed ? changeFormat(value) : moneyFormat(value), right: true, bold: o.bold });
  };
  const ratio = (r: number, c: number, v: number | null | undefined, o: { bold?: boolean; signed?: boolean } = {}) => {
    if (v === null || v === undefined || !Number.isFinite(v)) return put(r, c, c, '–', { right: true, bold: o.bold, color: 'ink-muted' });
    return put(r, c, c, v, { numFmt: o.signed ? PCT_CHANGE : PCT, right: true, bold: o.bold });
  };
  const tableHead = (r: number, cols: string[]) => {
    cols.forEach((text, i) => {
      const cell = put(r, T + i, T + i, text, { bold: true, color: 'ink-2', size: 9.5, right: i > 0 });
      cell.fill = fill('surface-sunken');
      cell.border = { top: thin('line'), bottom: thin('line-strong') };
    });
  };
  const rowLine = (r: number, n: number, total = false) => {
    for (let c = T; c < T + n; c++) ws.getCell(r, c).border = total ? { top: { style: 'thin', color: { argb: argb('ink') } }, bottom: thin('line') } : { bottom: thin('line') };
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

  // The chart numbers, in hidden columns O–T of this sheet (the charts plot hidden cells).
  for (let c = DATA_COL; c < DATA_COL + 6; c++) ws.getColumn(c).hidden = true;
  const writeData = (slot: number, head: string, items: ChartItem[]): { cats: CellRange; vals: CellRange } => {
    const lc = DATA_COL + slot * 2;
    ws.getCell(1, lc).value = head;
    ws.getCell(1, lc + 1).value = 'Amount (₹)';
    items.forEach((it, i) => {
      ws.getCell(i + 2, lc).value = it.label;
      const v = ws.getCell(i + 2, lc + 1);
      v.value = paise(it.value);
      v.numFmt = moneyFormat(it.value);
    });
    const last = Math.max(items.length + 1, 2);
    return { cats: { sheet: MIS, col: lc, firstRow: 2, lastRow: last }, vals: { sheet: MIS, col: lc + 1, firstRow: 2, lastRow: last } };
  };

  const charts: ChartPlacement[] = [];
  /**
   * A section's heading row: the name on the left, the chart kind on the right. With `newPage` a
   * printout starts the section on a new page, so a chart is never cut in two.
   */
  const sectionHead = (r: number, title: string, kind?: MisChartKind, newPage = false) => {
    if (newPage) ws.getRow(r - 1).addPageBreak();
    put(r, 1, 8, title, { size: 12, bold: true });
    if (kind) put(r, 9, LAST, `Chart: ${chartKindLabel(kind)}`, { size: 9, bold: true, color: 'brand-text', right: true });
    for (let c = 1; c <= LAST; c++) ws.getCell(r, c).border = { bottom: { style: 'medium', color: { argb: argb('brand') } } };
    ws.getRow(r).height = 22;
  };
  /** Places a section's chart in A–H from `body`, or a short line when there is nothing to draw. */
  const placeChart = (body: number, kind: MisChartKind, name: string, spec: SectionChart) => {
    if (!spec.items.length) {
      put(body, 1, 8, 'Nothing to chart this month.', { color: 'ink-muted' });
      return;
    }
    // Column H is 12 characters (about 850,000 EMU) wide; the chart stops just short of column I.
    charts.push({ sheet: MIS, name, from: { col: 0, row: body - 1 }, to: { col: 7, colOff: 760000, row: body - 1 + CHART_ROWS }, xml: chartXml(kind, spec) });
  };
  const positive = (items: ChartItem[]) => items.filter((i) => i.value > 0.5);

  // Section 1: organisation level.
  let r = 8;
  sectionHead(r, 'Organisation level', views.org);
  let body = r + 2;
  {
    const kind = views.org;
    const items = kind === 'line' ? orgLevels(st) : kind === 'bar' ? orgBars(st) : orgSlices(st);
    const ref = writeData(0, 'Organisation', items);
    const fills = items.map((i) => hex(i.label === 'Revenue' ? 'brand' : i.label === 'EBITDA' || i.label === 'PAT' ? (i.value >= 0 ? 'positive-mid' : 'danger-mid') : 'upcoming-mid'));
    const titles: Record<MisChartKind, string> = { line: 'Revenue to profit (₹)', bar: 'Revenue, costs and profit (₹)', donut: 'Where the income went (₹)' };
    placeChart(body, kind, 'Organisation level', {
      title: titles[kind],
      seriesName: 'Amount (₹)',
      items,
      ...ref,
      barDir: 'col',
      barColor: hex('brand'),
      barFills: fills,
      totals: orgSteps(st).map((x) => x.kind === 'total'),
    });
    tableHead(body, ['Statement', monthLabel(s.month), prevLabel, 'Change', 'Change %']);
    let tr = body + 1;
    for (const row of orgStatementRows(s)) {
      put(tr, T, T, row.label, { bold: row.total });
      money(tr, T + 1, row.now, { bold: row.total });
      money(tr, T + 2, row.before, { bold: row.total });
      money(tr, T + 3, row.before === null ? null : row.now - row.before, { bold: row.total, signed: true });
      ratio(tr, T + 4, row.before ? (row.now - row.before) / Math.abs(row.before) : null, { bold: row.total, signed: true });
      rowLine(tr, 5, row.total);
      tr++;
    }
    r = Math.max(body + CHART_ROWS, tr) + 2;
  }

  // Section 2: client level revenue (staff cost when the month has no sales file).
  {
    const kind = views.clients;
    const revenue = hasClientRevenue(s);
    const rows = clientRows(s);
    sectionHead(r, revenue ? 'Client level revenue' : 'Client level cost', rows.length ? kind : undefined, true);
    body = r + 2;
    if (!rows.length) {
      put(body, 1, LAST, 'No client figures this month', { color: 'ink-muted' });
      r = body + 2;
    } else {
      const raw = clientItems(s);
      const items = kind === 'donut' ? positive(raw) : raw;
      const ref = writeData(1, 'Client', items);
      const what = revenue ? 'Revenue' : 'Staff cost';
      const titles: Record<MisChartKind, string> = { line: `${what} by client (₹)`, bar: `${what} by client (₹)`, donut: `Share of ${what.toLowerCase()} by client (₹)` };
      placeChart(body, kind, 'Client level', { title: titles[kind], seriesName: `${what} (₹)`, items, ...ref, barDir: 'bar', barColor: hex('brand') });
      const cols = revenue ? ['Client', 'Revenue', 'Hours', 'Staff cost', 'Margin'] : ['Client', 'Hours', 'Staff cost'];
      tableHead(body, cols);
      let tr = body + 1;
      const sum = (pick: (x: (typeof rows)[number]) => number | null) => {
        const vals = rows.map(pick).filter((v): v is number => v !== null && Number.isFinite(v));
        return vals.length ? vals.reduce((t, v) => t + v, 0) : null;
      };
      const hoursCell = (row: number, c: number, v: number | null, bold = false) =>
        v === null ? put(row, c, c, '–', { right: true, color: 'ink-muted', bold }) : put(row, c, c, v, { numFmt: HOURS, right: true, bold });
      const write = (row: number, label: string, x: { revenue: number | null; hours: number | null; cost: number | null; margin: number | null }, bold = false) => {
        put(row, T, T, label, { bold });
        let c = T + 1;
        if (revenue) money(row, c++, x.revenue, { bold });
        hoursCell(row, c++, x.hours, bold);
        money(row, c, x.cost, { bold });
        if (revenue) money(row, c + 1, x.margin, { bold });
        rowLine(row, cols.length, bold);
      };
      for (const row of rows) write(tr++, row.customer, row);
      write(tr++, 'Total', { revenue: sum((x) => x.revenue), hours: sum((x) => x.hours), cost: sum((x) => x.cost), margin: sum((x) => x.margin) }, true);
      r = Math.max(body + CHART_ROWS, tr) + 2;
    }
  }

  // Section 3: service line revenue.
  {
    const kind = views.lines;
    sectionHead(r, 'Service line revenue', kind, true);
    body = r + 2;
    const raw = lineItems(s);
    const items = kind === 'donut' ? positive(raw) : raw;
    const ref = writeData(2, 'Service line', items);
    const titles: Record<MisChartKind, string> = { line: 'Revenue by service line (₹)', bar: 'Revenue by service line (₹)', donut: 'Share of revenue by service line (₹)' };
    placeChart(body, kind, 'Service line', { title: titles[kind], seriesName: 'Revenue (₹)', items, ...ref, barDir: 'bar', barColor: hex('data-1') });
    tableHead(body, ['Service line', 'Revenue', 'Cost', 'EBITDA', 'EBITDA %']);
    let tr = body + 1;
    const lines = lineSplit(s);
    for (const l of lines) {
      put(tr, T, T, l.label);
      money(tr, T + 1, l.revenue);
      money(tr, T + 2, l.cost);
      money(tr, T + 3, l.ebitda);
      ratio(tr, T + 4, l.ebitdaPct);
      rowLine(tr, 5);
      tr++;
    }
    // Revenue or overheads that no line carries, so the rows add up to the total exactly.
    const totalCost = st.revenue - st.ebitda;
    const restRevenue = paise(st.revenue - lines.reduce((t, l) => t + l.revenue, 0));
    const restCost = paise(totalCost - lines.reduce((t, l) => t + l.cost, 0));
    if (Math.abs(restRevenue) >= 0.01 || Math.abs(restCost) >= 0.01) {
      put(tr, T, T, 'Not on a service line', { color: 'ink-2' });
      money(tr, T + 1, restRevenue);
      money(tr, T + 2, restCost);
      money(tr, T + 3, restRevenue - restCost);
      ratio(tr, T + 4, null);
      rowLine(tr, 5);
      tr++;
    }
    put(tr, T, T, 'Total', { bold: true });
    money(tr, T + 1, st.revenue, { bold: true });
    money(tr, T + 2, totalCost, { bold: true });
    money(tr, T + 3, st.ebitda, { bold: true });
    ratio(tr, T + 4, st.ebitdaPct, { bold: true });
    rowLine(tr, 5, true);
    tr++;
    r = Math.max(body + CHART_ROWS, tr) + 2;
  }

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
