import { readFileSync } from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { exact, hours, monthLabel, monthLong, pct } from '../format';
import { paise, type MisSnapshot, type SalarySplit } from '../model';
import { sectionModel, ytdNote, type SectionModel, type TableCell, type TableRow } from '../section-views';
import { chartKindFor, DEFAULT_VIEWS, SECTION_KEYS, SECTION_TITLES, VIEW_OPTIONS, type MisCharts, type MisSectionKey, type MisViews } from '../views';
import { salariesTable } from '../xlsx';
import { REPORT, REPORT_SERIES, seriesColour } from './brand';
import { barChart, colLetter, doughnutChart, lineChart, type CellRange } from './charts';
import { addCharts, type ChartPlacement, type ImagePlacement } from './inject';

/**
 * MIS — the Excel report, laid out as the seniors' reference (owner, 2 Dec 2026). The first sheet,
 * "MIS", is one page: the SBC and VCFO Suite logos with the title, the client, the month, the
 * period and YTD; five KPI tiles with the change against last month; the three
 * sections side by side (Organisation, Client and Service line level), each under a navy band; and
 * the CFO notes along the bottom.
 *
 * Each section has a **Chart view** dropdown cell. Picking another view switches the section's
 * table, its chart and the chart's title through `CHOOSE` formulas over the four views' figures,
 * kept in hidden columns of the same sheet, so the file needs no macros (owner's choice). The chart
 * opens in the type chosen in the app; Excel's own *Change Chart Type* turns it into a pie, bar or
 * line. The tables on this sheet show the amounts exactly as the app does (₹ with Indian grouping,
 * or $), as text; the "Organisation", "Clients" and "Service lines" sheets hold every view's table
 * as numbers, for anyone who wants to calculate, each with its chart beside it. A manager's download adds "Salary detail" (one row
 * per person); nobody else ever gets per-person pay.
 *
 * Every figure comes from `../section-views.ts`, so the page, the PDF and this file agree.
 */

export type ReportOptions = {
  /** Per-person salary split, only for the book's manager or an admin. */
  splits?: SalarySplit[] | null;
  lineName?: (id: string | null) => string;
  /** The view of each section, as chosen on screen; defaults to `DEFAULT_VIEWS`. */
  views?: MisViews;
  /** The chart type of each section, as chosen on screen; a section left out uses its view's natural type. */
  charts?: Partial<MisCharts>;
  /** A line about the version, such as "Version 3 · published 1 Dec 2026", shown under the title. */
  version?: string | null;
};

const FONT = 'Roboto';
const MIS = 'MIS';
/** Each section is seven columns wide, with a narrow gap column between sections. */
const BLOCK = 7;
const blockStart = (b: number) => 1 + b * (BLOCK + 1);
/** The last visible column (W). */
const LAST = blockStart(2) + BLOCK - 1;
/** First hidden column of the views' figures. Each section has `SEC_W` columns of them. */
const DATA = LAST + 3;
const SEC_W = 50;
/** Within a section's data: four views of `VIEW_W` columns, then the switched chart data. */
const VIEW_W = 11;
const SWITCH = 4 * VIEW_W;
/** How many rows a section's chart takes. */
const CHART_ROWS = 16;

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

const PCT = '0.00%';
const HOURS = '#,##0.00';

const argbOf = (hex: string) => `FF${hex}`;
const solid = (hex: string): ExcelJS.Fill => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: argbOf(hex) } });
const font = (size: number, hex: string, bold = false): Partial<ExcelJS.Font> => ({ name: FONT, size, bold, color: { argb: argbOf(hex) } });
const thin = (hex: string): Partial<ExcelJS.Border> => ({ style: 'thin', color: { argb: argbOf(hex) } });

function previousMonth(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function periodRange(from: string, to: string = from): string {
  const [fy, fm] = from.split('-').map(Number);
  const [ty, tm] = to.split('-').map(Number);
  return `1-${MON[fm - 1]}-${fy} to ${new Date(Date.UTC(ty, tm, 0)).getUTCDate()}-${MON[tm - 1]}-${ty}`;
}

/** A table cell as the app shows it, so the MIS sheet reads like the dashboard. */
function cellText(c: TableCell): string {
  if (c.format === 'text') return String(c.value ?? '');
  if (c.value === null) return '–';
  if (typeof c.value === 'string') return c.value;
  if (c.format === 'pct') return pct(c.value, 2);
  if (c.format === 'hours') return hours(c.value);
  return exact(c.value);
}

/** The figures a view's chart plots: one label and one value per point (percentages as 67.97). */
function chartPoints(m: SectionModel): Array<{ label: string; value: number; tone: number }> {
  const c = m.chart;
  if (m.empty) return [];
  if (c.kind === 'line') {
    // The revenue-to-profit walk plots the running figure after each step; a plain line its own values.
    let level = 0;
    return c.steps.map((st, i) => {
      level = c.plain || st.kind === 'total' ? st.value : level + st.value;
      return { label: st.label, value: c.format === 'pct' ? level * 100 : level, tone: i };
    });
  }
  if (c.kind === 'pair')
    return c.items.flatMap((i) => [
      { label: `${i.label} · ${c.aLabel}`, value: i.a, tone: 1 },
      { label: `${i.label} · YTD avg`, value: i.b, tone: 2 },
    ]);
  const items = c.kind === 'donut' ? c.items.filter((i) => i.value > 0.5) : c.items;
  return items.map((i, n) => ({ label: i.label, value: c.kind === 'bar' && c.format === 'pct' ? i.value * 100 : i.value, tone: i.tone ?? n }));
}

const chartTitleOf = (m: SectionModel) =>
  m.empty
    ? `${m.viewLabel}: nothing to chart this month`
    : m.chart.kind === 'bar' && m.chart.format === 'pct'
      ? `${m.chartTitle} (%)`
      : m.chart.kind === 'line' && m.chart.format === 'pct'
        ? `${m.chartTitle} (%)`
        : m.chartTitle;

/**
 * Writes one view's table at (`row`, `col`) as numbers with their formats: the heading row, the
 * rows and the note under it. Returns the next free row. Used on the section sheets.
 */
function writeTable(ws: ExcelJS.Worksheet, row: number, col: number, m: SectionModel): number {
  const cell = (r: number, c: number) => ws.getCell(r, c);
  m.head.forEach((h, i) => {
    const x = cell(row, col + i);
    x.value = h;
    x.font = font(9.5, 'FFFFFF', true);
    x.fill = solid(REPORT.navy);
    x.alignment = { vertical: 'middle', horizontal: i ? 'right' : 'left', indent: 1, wrapText: true };
  });
  ws.getRow(row).height = 28;
  let r = row + 1;
  const write = (tr: TableRow) => {
    const bold = tr.kind === 'total' || tr.kind === 'subtotal';
    tr.cells.forEach((c, i) => {
      const x = cell(r, col + i);
      const colour = tr.kind === 'rest' ? REPORT.muted : REPORT.ink;
      if (c.format === 'text' || c.value === null || typeof c.value === 'string') {
        x.value = c.format === 'text' ? String(c.value ?? '') : '–';
        x.font = font(10, c.format === 'text' ? colour : REPORT.muted, bold);
        x.alignment = { vertical: 'middle', horizontal: c.format === 'text' ? 'left' : 'right', indent: 1, wrapText: i === 0 };
      } else {
        const v = c.format === 'money' ? paise(c.value) : c.value;
        x.value = v;
        x.numFmt = c.format === 'pct' ? PCT : c.format === 'hours' ? HOURS : moneyFormat(v);
        x.font = font(10, v < 0 && c.format === 'money' ? REPORT.danger : colour, bold);
        x.alignment = { vertical: 'middle', horizontal: 'right', indent: 1 };
      }
      if (tr.kind === 'total' || tr.kind === 'subtotal') x.fill = solid(REPORT.orangeSoft);
      x.border = tr.kind === 'total' ? { top: { style: 'thin', color: { argb: argbOf(REPORT.orange) } }, bottom: thin(REPORT.line) } : { bottom: thin(REPORT.line) };
    });
    r++;
  };
  for (const tr of m.rows) write(tr);
  if (m.note) {
    ws.mergeCells(r, col, r, col + Math.max(m.head.length, 1) - 1);
    const x = cell(r, col);
    x.value = m.note;
    x.font = font(8.5, REPORT.muted);
    x.alignment = { wrapText: true, vertical: 'top', indent: 1 };
    ws.getRow(r).height = Math.max(18, Math.ceil(m.note.length / 110) * 13);
    r++;
  }
  return r;
}

/** On a section sheet: the chart's first column (I), how many columns and rows it takes, and the first hidden data column (R). */
const SHEET_CHART_COL = 9;
const SHEET_CHART_COLS = 8;
const SHEET_CHART_ROWS = 15;
const SHEET_DATA = 18;

/**
 * Writes a view's chart figures into three hidden columns of its section sheet, starting at `col`
 * (row 2 the names, then one row per point), and returns the chart that plots them. The chart is
 * in the model's type (the type chosen in the app when it suits the view, else the view's natural
 * type); the paired Monthly vs YTD view is drawn as two bars per item.
 */
function sectionSheetChart(sh: ExcelJS.Worksheet, sheet: string, m: SectionModel, col: number): string | null {
  const c = m.chart;
  const title = chartTitleOf(m);
  const numFmt = moneyFormat(0);
  const range = (k: number, n: number): CellRange => ({ sheet, col: col + k, firstRow: 3, lastRow: 2 + Math.max(n, 1) });
  if (c.kind === 'pair') {
    if (!c.items.length) return null;
    sh.getCell(2, col).value = m.viewLabel;
    sh.getCell(2, col + 1).value = c.aLabel;
    sh.getCell(2, col + 2).value = 'YTD avg';
    c.items.forEach((it, i) => {
      sh.getCell(3 + i, col).value = it.label;
      sh.getCell(3 + i, col + 1).value = paise(it.a);
      sh.getCell(3 + i, col + 2).value = paise(it.b);
    });
    const n = c.items.length;
    return barChart({
      title,
      categories: c.items.map((i) => i.label),
      categoriesRef: range(0, n),
      numFmt,
      dir: 'bar',
      topDown: true,
      dataLabels: true,
      legend: true,
      series: [
        { name: c.aLabel, nameCell: { sheet, col: col + 1, row: 2 }, values: c.items.map((i) => paise(i.a)), valuesRef: range(1, n), color: REPORT_SERIES[1] },
        { name: 'YTD avg', nameCell: { sheet, col: col + 2, row: 2 }, values: c.items.map((i) => paise(i.b)), valuesRef: range(2, n), color: REPORT_SERIES[2] },
      ],
    });
  }
  const pts = chartPoints(m);
  if (!pts.length) return null;
  sh.getCell(2, col).value = m.viewLabel;
  sh.getCell(2, col + 1).value = title;
  pts.forEach((p, i) => {
    sh.getCell(3 + i, col).value = p.label;
    sh.getCell(3 + i, col + 1).value = paise(p.value);
  });
  const common = { title, categories: pts.map((p) => p.label), categoriesRef: range(0, pts.length), numFmt };
  const series = { name: m.viewLabel, values: pts.map((p) => paise(p.value)), valuesRef: range(1, pts.length) };
  const colours = pts.map((p) => seriesColour(p.tone));
  const kind = c.kind;
  if (kind === 'donut') return doughnutChart({ ...common, series: [series], colors: colours, valueLabels: false, percentLabels: true });
  if (kind === 'line') return lineChart({ ...common, series: [{ ...series, color: REPORT.navyMid }], dataLabels: true, legend: false });
  return barChart({ ...common, dir: 'bar', topDown: true, series: [{ ...series, color: REPORT_SERIES[1], points: colours.map((fill, idx) => ({ idx, fill })) }], dataLabels: true, legend: false });
}

/** Reads a logo for the header; a missing file leaves the logo out rather than failing the export. */
function logoPng(...parts: string[]): Uint8Array | null {
  try {
    return new Uint8Array(readFileSync(path.join(process.cwd(), 'public', ...parts)));
  } catch {
    return null;
  }
}

/** The workbook as cells (exceljs), plus where each chart and logo goes; they are added afterwards. */
export async function buildReport(s: MisSnapshot, opts: ReportOptions = {}): Promise<{ bytes: Uint8Array; charts: ChartPlacement[]; images: ImagePlacement[] }> {
  const views: MisViews = { ...DEFAULT_VIEWS, ...(opts.views ?? {}) };
  const chosen = opts.charts ?? {};
  const money = exact;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'VCFO Suite';
  wb.calcProperties = { fullCalcOnLoad: true };
  const ws = wb.addWorksheet(MIS, {
    views: [{ showGridLines: false }],
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 1, paperSize: 9, margins: { left: 0.3, right: 0.3, top: 0.35, bottom: 0.35, header: 0.2, footer: 0.2 } },
    properties: { defaultRowHeight: 16 },
  });
  for (let c = 1; c <= LAST; c++) {
    const inBlock = (c - 1) % (BLOCK + 1);
    ws.getColumn(c).width = inBlock === BLOCK ? 2 : inBlock === 0 ? 24 : 14.5;
  }

  const put = (
    r: number,
    c1: number,
    c2: number,
    value: ExcelJS.CellValue,
    o: { bold?: boolean; right?: boolean; center?: boolean; color?: string; size?: number; fill?: string; wrap?: boolean } = {},
  ) => {
    if (c2 > c1) ws.mergeCells(r, c1, r, c2);
    const cell = ws.getCell(r, c1);
    cell.value = value;
    cell.font = font(o.size ?? 10, o.color ?? REPORT.ink, o.bold);
    cell.alignment = { vertical: 'middle', horizontal: o.center ? 'center' : o.right ? 'right' : 'left', indent: o.center ? 0 : 1, wrapText: o.wrap };
    if (o.fill) for (let c = c1; c <= c2; c++) ws.getCell(r, c).fill = solid(o.fill);
    return cell;
  };

  // Rows 1–3: the logos (placed after the cells are written), the title and the period.
  const images: ImagePlacement[] = [];
  const sbc = logoPng('sbc-logo-light.png');
  const vcfo = logoPng('client-portal', 'vcfo-logo-on-white.png');
  if (sbc) images.push({ sheet: MIS, png: sbc, from: { col: 0, row: 0, colOff: 80000, rowOff: 60000 }, width: 132, height: 39, name: 'SBC' });
  if (vcfo) images.push({ sheet: MIS, png: vcfo, from: { col: 1, row: 0, colOff: 200000, rowOff: 80000 }, width: 160, height: 35, name: 'VCFO Suite' });
  put(1, 4, 12, 'Monthly MIS Dashboard', { size: 20, bold: true, color: REPORT.navy });
  put(2, 4, 12, s.orgName, { size: 12, bold: true, color: REPORT.navyMid });
  if (opts.version) put(3, 4, 12, opts.version, { size: 9, color: REPORT.muted });
  ws.getRow(1).height = 28;
  ws.getRow(2).height = 20;
  const ytd = s.ytd;
  put(1, blockStart(2) + 2, LAST, monthLong(s.month), { size: 14, bold: true, color: REPORT.navy });
  put(2, blockStart(2) + 2, LAST, `Period: ${periodRange(s.month)}`, { size: 9 });
  put(3, blockStart(2) + 2, LAST, `${ytd ? `YTD: ${periodRange(ytd.from, ytd.to)}  |  ` : ''}Currency: INR (₹)`, { size: 9 });
  const missing = ytd ? ytdNote(ytd) : null;
  if (missing) put(4, blockStart(2) + 2, LAST, missing, { size: 8.5, color: REPORT.danger });
  for (let r = 1; r <= 3; r++) ws.getCell(r, blockStart(2) + 1).border = { left: { style: 'medium', color: { argb: argbOf(REPORT.orange) } } };

  // Rows 5–7: the KPI tiles with the change against last month, and the decisions box.
  const k = s.kpis;
  const p = k.previous;
  const vs = `vs ${monthLabel(previousMonth(s.month))}`;
  const amountChange = (now: number, before: number | undefined) => {
    if (!p || before === undefined) return { text: 'No earlier month', tone: REPORT.muted };
    const d = now - before;
    const share = before ? ` (${d >= 0 ? '+' : '−'}${Math.abs((d / Math.abs(before)) * 100).toFixed(1)}%)` : '';
    return { text: `${d >= 0 ? '▲ +' : '▼ −'}${money(Math.abs(d))}${share} ${vs}`, tone: Math.abs(d) < 0.005 ? REPORT.muted : d > 0 ? REPORT.positive : REPORT.danger };
  };
  let marginChange = { text: 'No earlier month', tone: REPORT.muted as string };
  if (p && k.ebitdaPct !== null && p.ebitdaPct !== null) {
    const d = (k.ebitdaPct - p.ebitdaPct) * 100;
    marginChange = { text: `${d >= 0 ? '▲ +' : '▼ −'}${Math.abs(d).toFixed(2)} pts ${vs}`, tone: Math.abs(d) < 0.005 ? REPORT.muted : d > 0 ? REPORT.positive : REPORT.danger };
  }
  const tiles: Array<{ label: string; value: string; ch: { text: string; tone: string }; span: [number, number]; negative?: boolean }> = [
    { label: 'REVENUE', value: money(k.revenue), ch: amountChange(k.revenue, p?.revenue), span: [1, 3] },
    { label: 'EBITDA', value: money(k.ebitda), ch: amountChange(k.ebitda, p?.ebitda), span: [4, 7], negative: k.ebitda < 0 },
    { label: 'EBITDA %', value: pct(k.ebitdaPct, 2), ch: marginChange, span: [9, 11] },
    { label: 'PAT', value: money(k.pat), ch: amountChange(k.pat, p?.pat), span: [12, 15], negative: k.pat < 0 },
    { label: 'CASH & BANK', value: money(k.cashClosing), ch: amountChange(k.cashClosing, p?.cashClosing), span: [17, 19] },
  ];
  for (const t of tiles) {
    const [c1, c2] = t.span;
    put(5, c1, c2, t.label, { size: 9, bold: true, color: REPORT.navy });
    put(6, c1, c2, t.value, { size: 16, bold: true, color: t.negative ? REPORT.danger : REPORT.navy });
    put(7, c1, c2, t.ch.text, { size: 8.5, bold: true, color: t.ch.tone });
    for (let c = c1; c <= c2; c++) {
      const side = { left: c === c1 ? { style: 'medium' as const, color: { argb: argbOf(REPORT.orange) } } : undefined, right: c === c2 ? thin(REPORT.line) : undefined };
      ws.getCell(5, c).border = { top: thin(REPORT.line), ...side };
      ws.getCell(6, c).border = side;
      ws.getCell(7, c).border = { bottom: thin(REPORT.line), ...side };
    }
  }
  ws.getRow(6).height = 26;
  const decisions = s.notes.filter((n) => n.flag === 'needs_decision');
  put(5, 20, LAST, decisions.length ? `${decisions.length} decision${decisions.length === 1 ? '' : 's'} needed` : 'No decisions needed', {
    bold: true,
    color: decisions.length ? REPORT.danger : REPORT.positive,
  });
  ws.mergeCells(6, 20, 7, LAST);
  const dBody = ws.getCell(6, 20);
  dBody.value = decisions.length ? decisions[0].text : 'Nothing in the CFO notes needs a decision this month.';
  dBody.font = font(8.5, REPORT.ink);
  dBody.alignment = { wrapText: true, vertical: 'top', indent: 1 };
  for (let r = 5; r <= 7; r++) for (let c = 20; c <= LAST; c++) ws.getCell(r, c).fill = solid(decisions.length ? 'FDECEE' : 'E8F6EE');

  // The three sections, side by side.
  const charts: ChartPlacement[] = [];
  const BAND = 9;
  const VIEW_ROW = 10;
  const HINT_ROW = 11;
  const CHART_TOP = 12;
  const TABLE_TITLE = CHART_TOP + CHART_ROWS;
  const HEAD_ROW = TABLE_TITLE + 1;
  let lowest = HEAD_ROW;
  const ref = (r: number, c: number) => `$${colLetter(c)}$${r}`;
  const sheetRef = (r: number, c: number) => `'${MIS}'!${ref(r, c)}`;

  SECTION_KEYS.forEach((key: MisSectionKey, b) => {
    const c0 = blockStart(b);
    const c1 = c0 + BLOCK - 1;
    const base = DATA + b * SEC_W;
    const options = VIEW_OPTIONS[key] as Array<{ key: string; label: string }>;
    const all = options.map((o) => sectionModel(s, key, o.key, chosen[key]));
    const current = options.findIndex((o) => o.key === views[key]);
    const cur = Math.max(0, current);
    /**
     * A view's table as the MIS sheet shows it: the rows as text, or what to upload. The notes under
     * a table are long and a row is shared by the three sections side by side, so they are left to
     * the section sheets, where each table has the full width.
     */
    const linesOf = (m: SectionModel): Array<{ cells: string[]; kind: string }> =>
      m.empty ? [{ cells: [m.empty], kind: 'note' }] : m.rows.map((tr) => ({ cells: tr.cells.map((c) => cellText(c)), kind: tr.kind ?? '' }));
    const maxRows = Math.max(1, ...all.map((m) => linesOf(m).length));
    const maxPts = Math.max(1, ...all.map((m) => chartPoints(m).length));

    // The figures of all four views, in hidden columns: row 1 the titles, row 2 the head, then rows.
    all.forEach((m, v) => {
      const vc = base + v * VIEW_W;
      ws.getCell(1, vc).value = m.tableTitle;
      ws.getCell(1, vc + 8).value = chartTitleOf(m);
      const head = m.empty ? [] : m.head;
      for (let i = 0; i < BLOCK; i++) ws.getCell(2, vc + i).value = head[i] ?? '';
      const lines = linesOf(m);
      for (let r = 0; r < maxRows; r++) {
        for (let i = 0; i < BLOCK; i++) ws.getCell(3 + r, vc + i).value = lines[r]?.cells[i] ?? '';
        ws.getCell(3 + r, vc + 7).value = lines[r]?.kind ?? '';
      }
      const pts = chartPoints(m);
      for (let i = 0; i < maxPts; i++) {
        ws.getCell(3 + i, vc + 8).value = pts[i]?.label ?? '';
        ws.getCell(3 + i, vc + 9).value = pts[i] ? paise(pts[i].value) : { error: '#N/A' };
      }
    });
    // The view's labels for the dropdown, and which one is picked.
    const sw = base + SWITCH;
    options.forEach((o, v) => (ws.getCell(2 + v, sw + 3).value = o.label));
    const dropdown = ref(VIEW_ROW, c0 + 1);
    const idxCell = ws.getCell(1, sw + 3);
    idxCell.value = { formula: `MATCH(${dropdown},${ref(2, sw + 3)}:${ref(5, sw + 3)},0)`, result: cur + 1 };
    const idx = ref(1, sw + 3);
    /** The picked view's cell. Text cells end in `&""`, so an empty one stays empty instead of showing 0. */
    const pick = (r: number, offset: number, result: ExcelJS.CellValue, text = true): ExcelJS.CellValue => ({
      formula: `CHOOSE(${idx},${[0, 1, 2, 3].map((v) => ref(r, base + v * VIEW_W + offset)).join(',')})${text ? '&""' : ''}`,
      result: result as never,
    });
    // The switched chart data (labels, values) and title, which the chart plots.
    const curPts = chartPoints(all[cur]);
    ws.getCell(1, sw).value = pick(1, 8, chartTitleOf(all[cur]));
    for (let i = 0; i < maxPts; i++) {
      ws.getCell(3 + i, sw).value = pick(3 + i, 8, curPts[i]?.label ?? '');
      ws.getCell(3 + i, sw + 1).value = pick(3 + i, 9, curPts[i] ? paise(curPts[i].value) : { error: '#N/A' }, false);
    }

    // The band, the Chart view dropdown and the hint.
    put(BAND, c0, c1, `Profitability – ${SECTION_TITLES[key].replace(' level', ' Level')}`, { size: 12, bold: true, color: 'FFFFFF', fill: REPORT.navy });
    for (let c = c0; c <= c1; c++)
      ws.getCell(BAND, c).border = {
        ...(c === c0 ? { left: { style: 'thick' as const, color: { argb: argbOf(REPORT.orange) } } } : {}),
        bottom: { style: 'medium', color: { argb: argbOf(REPORT.orange) } },
      };
    ws.getRow(BAND).height = 24;
    put(VIEW_ROW, c0, c0, 'Chart view:', { bold: true, right: true, size: 10 });
    const dd = put(VIEW_ROW, c0 + 1, c0 + 3, options[cur].label, { bold: true, color: REPORT.navy });
    for (let c = c0 + 1; c <= c0 + 3; c++)
      ws.getCell(VIEW_ROW, c).border = { top: thin(REPORT.info), bottom: thin(REPORT.info), left: c === c0 + 1 ? thin(REPORT.info) : undefined, right: c === c0 + 3 ? thin(REPORT.info) : undefined };
    dd.dataValidation = { type: 'list', allowBlank: false, formulae: [`${ref(2, sw + 3)}:${ref(5, sw + 3)}`], showErrorMessage: true, errorTitle: 'Chart view', error: 'Pick one of the four views.' };
    put(VIEW_ROW, c0 + 4, c1, '▼ pick a view', { size: 8.5, color: REPORT.muted });
    put(HINT_ROW, c0, c1, 'Right-click the chart › Change Chart Type for a pie, bar or line.', { size: 8, color: REPORT.muted });

    // The chart, in the type chosen in the app.
    const cats: CellRange = { sheet: MIS, col: sw, firstRow: 3, lastRow: 2 + maxPts };
    const vals: CellRange = { sheet: MIS, col: sw + 1, firstRow: 3, lastRow: 2 + maxPts };
    const kind = chartKindFor(key, views[key], chosen[key]);
    const labels = Array.from({ length: maxPts }, (_, i) => curPts[i]?.label ?? '');
    const values = Array.from({ length: maxPts }, (_, i) => (curPts[i] ? paise(curPts[i].value) : null));
    const colours = Array.from({ length: maxPts }, (_, i) => seriesColour(curPts[i]?.tone ?? i));
    const numFmt = moneyFormat(0);
    const common = { title: chartTitleOf(all[cur]), titleRef: sheetRef(1, sw), categories: labels, categoriesRef: cats, numFmt };
    const series = { name: all[cur].viewLabel, values, valuesRef: vals };
    const xml =
      kind === 'donut'
        ? doughnutChart({ ...common, series: [series], colors: colours, valueLabels: false, percentLabels: true })
        : kind === 'line'
          ? lineChart({ ...common, series: [{ ...series, color: REPORT.navyMid }], dataLabels: true, legend: false })
          : barChart({ ...common, dir: 'bar', topDown: true, series: [{ ...series, color: REPORT_SERIES[1], points: colours.map((fill, idx) => ({ idx, fill })) }], dataLabels: true, legend: false });
    charts.push({ sheet: MIS, name: SECTION_TITLES[key], from: { col: c0 - 1, row: CHART_TOP - 1 }, to: { col: c1, row: CHART_TOP - 1 + CHART_ROWS }, xml });

    // The table: its title, head and rows follow the dropdown.
    const tt = ws.getCell(TABLE_TITLE, c0);
    ws.mergeCells(TABLE_TITLE, c0, TABLE_TITLE, c1);
    tt.value = pick(1, 0, all[cur].tableTitle);
    tt.font = font(11, REPORT.navy, true);
    tt.border = { left: { style: 'thick', color: { argb: argbOf(REPORT.orange) } } };
    tt.alignment = { vertical: 'middle', indent: 1 };
    ws.getRow(TABLE_TITLE).height = 20;
    const curHead = all[cur].empty ? [] : all[cur].head;
    for (let i = 0; i < BLOCK; i++) {
      const x = ws.getCell(HEAD_ROW, c0 + i);
      x.value = pick(2, i, curHead[i] ?? '');
      x.font = font(8.5, 'FFFFFF', true);
      x.fill = solid(REPORT.navy);
      x.alignment = { vertical: 'middle', horizontal: i ? 'right' : 'left', indent: 1, wrapText: true };
    }
    ws.getRow(HEAD_ROW).height = 30;
    const curLines = linesOf(all[cur]);
    const kindCol = base + SWITCH + 5;
    for (let r = 0; r < maxRows; r++) {
      const row = HEAD_ROW + 1 + r;
      ws.getCell(row, kindCol).value = pick(3 + r, 7, curLines[r]?.kind ?? '');
      for (let i = 0; i < BLOCK; i++) {
        const x = ws.getCell(row, c0 + i);
        x.value = pick(3 + r, i, curLines[r]?.cells[i] ?? '');
        x.font = font(9, REPORT.ink);
        x.alignment = { vertical: 'middle', horizontal: i ? 'right' : 'left', indent: 1, wrapText: i === 0 };
        x.border = { bottom: thin(REPORT.line) };
      }
    }
    // Row styles follow the view: totals and subtotals in the reference's soft orange, the costs no
    // client or line carries in grey, negative amounts in red, the note in small grey.
    const first = HEAD_ROW + 1;
    const last = HEAD_ROW + maxRows;
    const range = `${colLetter(c0)}${first}:${colLetter(c1)}${last}`;
    const kindRef = `$${colLetter(kindCol)}${first}`;
    ws.addConditionalFormatting({
      ref: range,
      rules: [
        {
          type: 'expression',
          priority: 1,
          formulae: [`${kindRef}="total"`],
          style: {
            font: { bold: true, color: { argb: argbOf(REPORT.ink) } },
            fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: argbOf(REPORT.orangeSoft) } },
            border: { top: { style: 'thin', color: { argb: argbOf(REPORT.orange) } } },
          },
        },
        {
          type: 'expression',
          priority: 2,
          formulae: [`${kindRef}="subtotal"`],
          style: { font: { bold: true }, fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: argbOf(REPORT.orangeSoft) } } },
        },
        { type: 'expression', priority: 3, formulae: [`${kindRef}="note"`], style: { font: { italic: true, color: { argb: argbOf(REPORT.muted) } } } },
        { type: 'expression', priority: 4, formulae: [`LEFT(${colLetter(c0)}${first},1)="−"`], style: { font: { color: { argb: argbOf(REPORT.danger) } } } },
        { type: 'expression', priority: 5, formulae: [`${kindRef}="rest"`], style: { font: { color: { argb: argbOf(REPORT.muted) } } } },
      ],
    });
    lowest = Math.max(lowest, last);
  });
  for (let c = DATA; c < DATA + 3 * SEC_W; c++) ws.getColumn(c).hidden = true;

  // The CFO notes along the bottom: decisions first, at most three, as the reference shows them.
  const nr = lowest + 2;
  const notes = [...decisions, ...s.notes.filter((n) => n.flag !== 'needs_decision')].slice(0, 3);
  ws.mergeCells(nr, 1, nr + 2, 2);
  const head = ws.getCell(nr, 1);
  head.value = 'CFO Management Notes & Action Items';
  head.font = font(12, 'FFFFFF', true);
  head.fill = solid(REPORT.navy);
  head.alignment = { wrapText: true, vertical: 'middle', indent: 1 };
  const spans: Array<[number, number]> = [
    [4, 9],
    [10, 16],
    [17, LAST],
  ];
  const tagColour = (flag: string, i: number) => (flag === 'needs_decision' ? REPORT.danger : [REPORT.info, REPORT.positive, REPORT.orange][i % 3]);
  if (!notes.length) put(nr, 4, LAST, 'No CFO notes were accepted for this month.', { color: REPORT.muted });
  notes.forEach((n, i) => {
    const [a, z] = spans[i];
    put(nr, a, z, n.flag === 'needs_decision' ? 'Needs Decision' : n.category.charAt(0).toUpperCase() + n.category.slice(1), { bold: true, color: tagColour(n.flag, i), size: 11 });
    ws.mergeCells(nr + 1, a, nr + 2, z);
    const t = ws.getCell(nr + 1, a);
    t.value = n.text;
    t.font = font(9, REPORT.ink);
    t.alignment = { wrapText: true, vertical: 'top', indent: 1 };
    ws.getCell(nr, a).border = { left: thin(REPORT.line) };
  });
  ws.getRow(nr + 1).height = 22;
  ws.getRow(nr + 2).height = 22;
  put(nr + 4, 1, LAST, `Prepared with VCFO Suite by SBC from the published version · ${s.periodText ?? monthLabel(s.month)} · every amount exact · each section's dropdown switches its view`, {
    size: 8,
    color: REPORT.muted,
  });
  ws.pageSetup.printArea = `A1:${colLetter(LAST)}${nr + 4}`;

  // One sheet per section with the tables of all four views as numbers, for anyone who calculates,
  // and each view's chart to the right of its table (owner, 2 Dec 2026: "visual views for all the sub
  // sections too"). The chart's figures sit in hidden columns of the same sheet, from column R.
  const sheetNames: Record<MisSectionKey, string> = { org: 'Organisation', clients: 'Clients', lines: 'Service lines' };
  for (const key of SECTION_KEYS) {
    const name = sheetNames[key];
    const sh = wb.addWorksheet(name, { views: [{ showGridLines: false }], pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 } });
    sh.columns = [{ width: 34 }, ...Array.from({ length: 6 }, () => ({ width: 19 })), { width: 3 }, ...Array.from({ length: SHEET_CHART_COLS }, () => ({ width: 12 }))];
    const t = sh.getCell(1, 1);
    t.value = `${s.orgName} · ${SECTION_TITLES[key]} · ${monthLong(s.month)} · INR`;
    t.font = font(14, REPORT.navy, true);
    let row = 3;
    (VIEW_OPTIONS[key] as Array<{ key: string; label: string }>).forEach((o, v) => {
      const m = sectionModel(s, key, o.key, chosen[key]);
      const top = row;
      const h = sh.getCell(row, 1);
      h.value = `${o.label} · ${m.tableTitle}`;
      h.font = font(11.5, REPORT.orange, true);
      row++;
      if (m.empty) {
        sh.getCell(row, 1).value = m.empty;
        sh.getCell(row, 1).font = font(10, REPORT.muted);
        row += 2;
        return;
      }
      const end = writeTable(sh, row, 1, m);
      // The chart spans the view's heading and table, and at least `SHEET_CHART_ROWS` rows.
      const span = Math.max(end - top, SHEET_CHART_ROWS);
      const xml = sectionSheetChart(sh, name, m, SHEET_DATA + v * 3);
      if (xml)
        charts.push({ sheet: name, name: `${name} · ${o.label}`, from: { col: SHEET_CHART_COL - 1, row: top - 1 }, to: { col: SHEET_CHART_COL - 1 + SHEET_CHART_COLS, row: top - 1 + span }, xml });
      row = top + span + 2;
    });
    for (let c = SHEET_DATA; c < SHEET_DATA + 12; c++) sh.getColumn(c).hidden = true;
  }

  // Salary detail: the manager's download only.
  if (opts.splits && opts.splits.length) {
    const t = salariesTable(opts.splits, opts.lineName ?? (() => '–'), s.month);
    const sd = wb.addWorksheet('Salary detail', { views: [{ state: 'frozen', ySplit: 1 }] });
    sd.addRow(t.columns).eachCell((c) => {
      c.font = font(10, 'FFFFFF', true);
      c.fill = solid(REPORT.navy);
    });
    for (const row of t.rows) sd.addRow(row.map((v) => (v === null ? '' : v))).eachCell((c) => (c.font = font(10, REPORT.ink)));
    sd.columns.forEach((c, i) => (c.width = i === 0 ? 26 : 14));
  }

  wb.views = [{ x: 0, y: 0, width: 20000, height: 12000, firstSheet: 0, activeTab: 0, visibility: 'visible' }];
  return { bytes: new Uint8Array(await wb.xlsx.writeBuffer()), charts, images };
}

/** The finished report: the cells, then the native charts and the logos added to the package. */
export async function misReportWorkbook(s: MisSnapshot, opts: ReportOptions = {}): Promise<Uint8Array> {
  const { bytes, charts, images } = await buildReport(s, opts);
  return addCharts(bytes, charts, images);
}

export function reportFileName(s: MisSnapshot): string {
  return `MIS Report ${s.orgName.replace(/[\\/:*?"<>|]+/g, ' ').trim()} ${monthLabel(s.month)}.xlsx`;
}
