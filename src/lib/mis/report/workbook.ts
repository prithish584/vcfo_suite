import { readFileSync } from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { exact, hours, monthLabel, monthLong, pct } from '../format';
import { lateEntriesNote, lateEntriesTitle, reportStatusLabel } from '../close';
import { paise, type MisSnapshot, type SalarySplit } from '../model';
import { padToTotals, sectionModel, ytdNote, type SectionModel, type TableCell, type TableRow } from '../section-views';
import { orgPnl } from '../sections';
import { BAND_COLOURS, BAND_TEXT, bandRuleText, type Band } from '../bands';
import { DEFAULT_VIEWS, SECTION_KEYS, SECTION_TITLES, visibleViewOptions, type MisCharts, type MisSectionKey, type MisViews } from '../views';
import { salariesTable } from '../xlsx';
import { REPORT, REPORT_SERIES, seriesColour } from './brand';
import { resolveCalc } from './calc';
import { colLetter, switchCharts, type SwitchLayer, type SwitchType } from './charts';
import { addCharts, type Anchor, type ChartPlacement, type ImagePlacement } from './inject';
import { absRef, PICKER_BORDER, PICKER_LABEL, switchedValues, typeDropdown, writeSwitchHelpers, type RoundSource } from './switch';

/**
 * MIS — the Excel report, laid out as the one-page PDF (owner, 2 Dec 2026). The first sheet, "MIS",
 * is one A4 landscape page on a pale background: the SBC and VCFO Suite logos with the title and the
 * client, and the month, period and YTD behind an orange rule; five KPI tiles, each with an orange
 * icon cell and the change against last month; the three sections side by side (Organisation,
 * Client and Service line level) as white cards under navy bands; and the CFO notes strip along the
 * bottom.
 *
 * Under each band sit the words "Chart view" and a white box with the view's name, which is a
 * dropdown cell, drawn as the app draws its menu. Picking another view switches the section's
 * table, its chart and the chart's title through `CHOOSE` formulas over the four views' figures,
 * kept in hidden columns of the same sheet, so the file needs no macros (owner's choice). Each chart
 * sits in a card whose title bar holds the chart's title and a "Chart type" picker that redraws it
 * as a Donut, Pie, Bar, Column, Line or Area (`./switch.ts`). The tables on this sheet show the
 * amounts exactly as the app does (₹ with Indian grouping), as text; the "Organisation", "Clients"
 * and "Service lines" sheets hold every view's table as numbers, all of one width, each with its
 * chart card on the right, in the same columns for every view. There a figure that follows from its
 * table is a formula (`./calc.ts`), and every figure says in words how it is worked out when it is
 * clicked (an input message; the file has no cell notes). The Organisation sheet opens with Monthly
 * vs YTD. A manager's download adds "Salary detail" (one row per person); nobody else ever gets
 * per-person pay.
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
/** Each section's table is seven columns wide. */
const BLOCK = 7;

/**
 * The MIS sheet's column grid, as 1-based column numbers. Each section is a white card: a narrow
 * pad column (which holds the band's orange icon), seven table columns and a narrow right pad, with a
 * page-coloured gap between the cards. Each KPI tile needs a narrow orange icon cell at its own left
 * edge, and five tiles do not line up with three sections, so a few table columns are preceded by a
 * spacer pair (a gap column and an icon column). Inside a table the spacers carry the table's own
 * fill and lines, so they only read as a little extra room between two columns.
 */
type Grid = {
  widths: number[];
  /** Per section: its pad column (the band icon), its seven table columns and its right pad. */
  blocks: Array<{ pad: number; table: number[]; end: number }>;
  /** Per KPI tile: its icon column and its last column. */
  tiles: Array<{ icon: number; end: number }>;
  /** The right margin, the last column the page prints. */
  last: number;
};

/** Where tiles two to five start: before this table column of this section. */
const TILE_STARTS: Array<[number, number]> = [
  [0, 4],
  [1, 1],
  [1, 6],
  [2, 2],
];

function misGrid(): Grid {
  const widths: number[] = [];
  const add = (w: number) => widths.push(w);
  add(1.5);
  const blocks: Grid['blocks'] = [];
  const icons: number[] = [];
  const gaps: number[] = [];
  for (let b = 0; b < 3; b++) {
    const pad = add(3.6);
    if (b === 0) icons.push(pad);
    const table: number[] = [];
    for (let i = 0; i < BLOCK; i++) {
      if (TILE_STARTS.some(([sb, si]) => sb === b && si === i)) {
        gaps.push(add(1.6));
        icons.push(add(3.6));
      }
      // The middle section has one spacer pair more, so its columns are a little narrower.
      table.push(add(i === 0 ? 19 : b === 1 ? 11.6 : 12.4));
    }
    blocks.push({ pad, table, end: add(1.2) });
    if (b < 2) add(1.6);
  }
  const last = add(1.5);
  const tiles = icons.map((icon, i) => ({ icon, end: i < gaps.length ? gaps[i] - 1 : blocks[2].end }));
  return { widths, blocks, tiles, last };
}

const GRID = misGrid();
/** The last visible column. */
const LAST = GRID.last;
/** First hidden column of the views' figures. Each section has `SEC_W` columns of them. */
const DATA = LAST + 3;
const SEC_W = 160;
/**
 * Within a section's data: four views of `VIEW_W` columns, then the switched chart data. A view's
 * columns: 0–6 its table, 7 each row's kind, 8–10 its chart's labels and series, 11–12 what its Donut
 * and Pie draw, 13 the walk's steps, 14 each table row's band and 15 each slice's band. Row 1 holds the
 * table's title (0), the band rule line (7) and the chart's title (8).
 */
const VIEW_W = 16;
const SWITCH = 4 * VIEW_W;

/** The MIS sheet's rows, top to bottom; the tables, the notes and the footer follow the longest table. */
const ROW = { title: 2, client: 3, version: 4, missing: 5, tileLabel: 7, tileValue: 8, tileChange: 9, band: 11, view: 12, chart: 13 };
/** How many rows a section's chart takes. */
const CHART_ROWS = 18;
const TABLE_TITLE = ROW.chart + CHART_ROWS;
const HEAD_ROW = TABLE_TITLE + 1;

/** A column's width in pixels, as Excel draws it at 100%, so a logo can be placed by pixels. */
const colPx = (w: number) => Math.round(w * 7 + 5);
function anchorAt(px: number, row: number, rowOffPx: number): Anchor {
  let col = 0;
  let x = px;
  while (col < GRID.widths.length - 1 && x >= colPx(GRID.widths[col])) {
    x -= colPx(GRID.widths[col]);
    col++;
  }
  return { col, row, colOff: x * 9525, rowOff: rowOffPx * 9525 };
}

/** Splits the columns `from`..`to` into `n` runs of about equal width. */
function splitCols(from: number, to: number, n: number): Array<[number, number]> {
  const w = (c: number) => GRID.widths[c - 1];
  let total = 0;
  for (let c = from; c <= to; c++) total += w(c);
  const out: Array<[number, number]> = [];
  let start = from;
  let sum = 0;
  for (let c = from; c <= to; c++) {
    sum += w(c);
    if (out.length < n - 1 && sum >= (total * (out.length + 1)) / n) {
      out.push([start, c]);
      start = c + 1;
    }
  }
  out.push([start, to]);
  return out;
}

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
/** A margin as the charts plot it (67.97), shown with its sign. */
const MARGIN_FMT = '0.00"%"';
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

/** One point a view's chart plots, with its palette slot and, on a banded section, its performance band. */
type ChartPoint = { label: string; value: number; tone: number; band?: Band };

/**
 * A point's colour: its performance band's when it has one (owner, 10 Dec 2026: navy, orange, red,
 * or grey for a row with no margin of its own), else its palette slot, as the dashboard colours it.
 */
const pointColour = (p: { tone: number; band?: Band }) => (p.band ? BAND_COLOURS[p.band] : seriesColour(p.tone));
/** The colour of a label drawn on a banded point's own fill; a point without a band keeps the chart's dark ink. */
const pointText = (band: Band | undefined) => (band ? BAND_TEXT[band] : undefined);

/** The figures a view's chart plots: one label and one value per point (percentages as 67.97). */
function chartPoints(m: SectionModel): ChartPoint[] {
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
  // Margins are plotted as 67.97, not 0.6797, so they keep their decimals in the chart's figures.
  return items.map((i, n) => ({ label: i.label, value: c.format === 'pct' ? i.value * 100 : i.value, tone: i.tone ?? n, ...(i.band ? { band: i.band } : {}) }));
}

/**
 * The same view with a chart that keeps each item's band: a banded view chosen as a line plots the
 * bar version of its figures (the same points in the same order), since a line's steps carry no band.
 */
function banded(s: MisSnapshot, key: MisSectionKey, view: string, m: SectionModel): SectionModel {
  return m.bands && m.chart.kind === 'line' ? sectionModel(s, key, view, 'bar') : m;
}

const chartTitleOf = (m: SectionModel) =>
  m.empty
    ? `${m.viewLabel}: nothing to chart this month`
    : m.chart.kind === 'bar' && m.chart.format === 'pct'
      ? `${m.chartTitle} (%)`
      : m.chart.kind === 'line' && m.chart.format === 'pct'
        ? `${m.chartTitle} (%)`
        : m.chartTitle;

/** A table's look (owner, 3 Dec 2026, option 16A): light bands, light lines between rows and columns, and the card title bar's fill. */
const TABLE = { band: 'F6F8FB', grid: 'E6EAF0', bar: 'EEF1F6' } as const;

/** Thin lines on all four sides of a table cell, the top one in `top` (the totals row's dark rule). */
const gridBorder = (top: string = TABLE.grid): Partial<ExcelJS.Borders> => ({ top: thin(top), bottom: thin(TABLE.grid), left: thin(TABLE.grid), right: thin(TABLE.grid) });

/** Excel's limits on an input message's title and text. */
const PROMPT_TITLE_MAX = 32;
const PROMPT_MAX = 255;

/** Shortens `text` to `max` characters with an ellipsis. */
const clip = (text: string, max: number) => (text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`);

/**
 * Explains a cell when it is clicked (owner, 3 Dec 2026, option 15A): a data validation that allows
 * any value and shows an input message, instead of a cell note with its red corner. Excel refuses a
 * title over 32 characters and a message over 255, so both are cut to fit. `formula`, when given and
 * when it fits, follows the sentence on its own line (`inject.ts` keeps the line break).
 */
function explain(cell: ExcelJS.Cell, title: string, message: string, formula?: string | null): void {
  const said = message.replace(/\s+/g, ' ').trim();
  const withFormula = formula ? `${said}\n= ${formula}` : said;
  cell.dataValidation = {
    type: 'any' as ExcelJS.DataValidation['type'],
    formulae: [],
    showInputMessage: true,
    promptTitle: clip(title.replace(/\s+/g, ' ').trim(), PROMPT_TITLE_MAX),
    prompt: withFormula.length <= PROMPT_MAX ? withFormula : clip(said, PROMPT_MAX),
  };
}

/**
 * Writes one view's table at (`row`, `col`) as numbers with their formats: the heading row, the
 * rows and the note under it. Returns the next free row. Used on the section sheets.
 *
 * Every table on a sheet is `width` columns wide (owner, 3 Dec 2026, option 13A), so the tables
 * line up and their charts can share one column: a narrower table's first column is merged across
 * the extra columns and its figures keep to the right edge. Rows are banded and ruled in light
 * lines between rows and columns; the head is navy and a total row soft orange under a dark rule.
 * A figure with `how` explains itself when clicked (`explain`), with its formula when it has one.
 */
function writeTable(ws: ExcelJS.Worksheet, row: number, col: number, m: SectionModel, width = m.head.length): number {
  const cell = (r: number, c: number) => ws.getCell(r, c);
  const extra = Math.max(0, width - m.head.length);
  /** The sheet column of table column `i`: the first spans the extra columns, the others follow. */
  const at = (i: number) => (i === 0 ? col : col + extra + i);
  const last = col + Math.max(width, m.head.length) - 1;
  /** Styles every cell of row `r` (fill and lines), then merges the first column's run. */
  const lay = (r: number, fill: string | null, border: Partial<ExcelJS.Borders>) => {
    for (let c = col; c <= last; c++) {
      const x = cell(r, c);
      if (fill) x.fill = solid(fill);
      x.border = border;
    }
    if (extra) ws.mergeCells(r, col, r, col + extra);
  };
  lay(row, REPORT.navy, { top: thin(REPORT.navy), bottom: thin(REPORT.navy), left: thin(REPORT.navyMid), right: thin(REPORT.navyMid) });
  m.head.forEach((h, i) => {
    const x = cell(row, at(i));
    x.value = h;
    x.font = font(9.5, 'FFFFFF', true);
    x.alignment = { vertical: 'middle', horizontal: i ? 'right' : 'left', indent: 1, wrapText: true };
  });
  ws.getRow(row).height = 28;
  let r = row + 1;
  // The figure each cell holds as written (money to the paisa), which a formula of another cell reads.
  const written = (c: TableCell | undefined): number | null => (!c || c.format === 'text' || typeof c.value !== 'number' ? null : c.format === 'money' ? paise(c.value) : c.value);
  const kinds = m.rows.map((tr) => tr.kind);
  const a1 = (i: number, c: number) => `${colLetter(at(c))}${row + 1 + i}`;
  const write = (tr: TableRow, k: number) => {
    const bold = tr.kind === 'total' || tr.kind === 'subtotal';
    lay(r, bold ? REPORT.orangeSoft : k % 2 ? TABLE.band : null, gridBorder(tr.kind === 'total' ? REPORT.navy : TABLE.grid));
    const rowName = String(tr.cells[0]?.value ?? '');
    tr.cells.forEach((c, i) => {
      const x = cell(r, at(i));
      const colour = tr.kind === 'rest' ? REPORT.muted : REPORT.ink;
      let formula: string | null = null;
      if (c.format === 'text' || c.value === null || typeof c.value === 'string') {
        x.value = c.format === 'text' ? String(c.value ?? '') : '–';
        x.font = font(10, c.format === 'text' ? colour : REPORT.muted, bold);
        // A banded row's name starts with a small dot in its band's colour, as the dashboard draws it.
        // The dot is rich text in the name's own cell, so no column moves and every formula keeps its references.
        if (i === 0 && tr.band && c.format === 'text')
          x.value = { richText: [{ text: '● ', font: font(8, BAND_COLOURS[tr.band], true) }, { text: String(c.value ?? ''), font: font(10, colour, bold) }] };
        x.alignment = { vertical: 'middle', horizontal: c.format === 'text' ? 'left' : 'right', indent: 1, wrapText: i === 0 };
      } else {
        const v = c.format === 'money' ? paise(c.value) : c.value;
        // The cell holds its formula when the formula gives the figure the app shows; else the figure.
        const f = c.calc ? resolveCalc(c.calc, { row: k, col: i, kinds, ref: a1, val: (ri, ci) => written(m.rows[ri]?.cells[ci]) }) : null;
        const same = f !== null && Math.abs(f.value - v) < (c.format === 'pct' ? 0.00005 : 0.005);
        if (same) formula = f.formula;
        x.value = same ? { formula: f.formula, result: v } : v;
        x.numFmt = c.format === 'pct' ? PCT : c.format === 'hours' ? HOURS : moneyFormat(v);
        x.font = font(10, v < 0 && c.format === 'money' ? REPORT.danger : colour, bold);
        x.alignment = { vertical: 'middle', horizontal: 'right', indent: 1 };
      }
      if (c.how && c.format !== 'text' && c.value !== null) explain(x, `${m.head[i] ?? ''} · ${rowName}`, c.how, formula);
    });
    r++;
  };
  m.rows.forEach(write);
  if (m.note) {
    ws.mergeCells(r, col, r, last);
    const x = cell(r, col);
    x.value = m.note;
    x.font = font(8.5, REPORT.muted);
    x.alignment = { wrapText: true, vertical: 'top', indent: 1 };
    ws.getRow(r).height = Math.max(18, Math.ceil(m.note.length / 110) * 13);
    r++;
  }
  return r;
}

/** A thin outline around a block of cells, added to whatever borders its edge cells already have; `open` leaves its top edge out. */
function outlineCells(ws: ExcelJS.Worksheet, r1: number, c1: number, r2: number, c2: number, hex: string = REPORT.line, open = false): void {
  for (let r = r1; r <= r2; r++)
    for (let c = c1; c <= c2; c++) {
      if (r !== r1 && r !== r2 && c !== c1 && c !== c2) continue;
      const x = ws.getCell(r, c);
      x.border = {
        ...x.border,
        ...(r === r1 && !open ? { top: thin(hex) } : {}),
        ...(r === r2 ? { bottom: thin(hex) } : {}),
        ...(c === c1 ? { left: thin(hex) } : {}),
        ...(c === c2 ? { right: thin(hex) } : {}),
      };
    }
}

/**
 * Merges cells `c1`..`c2` of `row` and gives each cell back the border it had. exceljs gives every
 * merged cell the first cell's style, which would drop a card outline's right and bottom edges.
 * Each cell gets a style object of its own, since the merge leaves them sharing one.
 */
function mergeKeepingBorders(ws: ExcelJS.Worksheet, row: number, c1: number, c2: number): void {
  if (c2 <= c1) return;
  const borders = Array.from({ length: c2 - c1 + 1 }, (_, i) => ws.getCell(row, c1 + i).border);
  ws.mergeCells(row, c1, row, c2);
  borders.forEach((border, i) => {
    const x = ws.getCell(row, c1 + i);
    x.style = { ...x.style, border: { ...(border ?? {}) } };
  });
}

/**
 * The small muted line under a banded chart that says how this month's bands were set
 * (`bandRuleText`), on row `row` from `c1` to `c2`: a dot in each band's colour, then the rule. It
 * wraps onto a second line when the card is narrow.
 */
function bandRuleCell(ws: ExcelJS.Worksheet, row: number, c1: number, c2: number, rule: string): void {
  mergeKeepingBorders(ws, row, c1, c2);
  const x = ws.getCell(row, c1);
  const dots = (['good', 'average', 'bad'] as const).map((b) => ({ text: '●', font: font(8, BAND_COLOURS[b], true) }));
  x.value = { richText: [...dots, { text: `  ${rule}`, font: font(8, REPORT.muted) }] };
  x.alignment = { vertical: 'middle', horizontal: 'left', indent: 1, wrapText: true };
  ws.getRow(row).height = Math.max(ws.getRow(row).height ?? 0, 26);
}

/**
 * The title bar of a chart card (owner, 3 Dec 2026, option 14A), on row `row` from `c1` to `c2`: a
 * pale grey-blue bar with a thin line under it (the card's outline, drawn first, keeps its sides), the chart's title on the left (`title`, merged to
 * `titleEnd`), and on the right the words "▸ Change chart" (merged from `titleEnd + 1` to
 * `pickCol - 1`) beside the Chart type picker in `pickCol`..`c2`, drawn as a button. Returns the title cell.
 */
function cardBar(ws: ExcelJS.Worksheet, o: { row: number; c1: number; c2: number; titleEnd: number; pickCol: number; title: ExcelJS.CellValue; type: SwitchType }): ExcelJS.Cell {
  const { row, c1, c2, titleEnd, pickCol } = o;
  for (let c = c1; c <= c2; c++) {
    const x = ws.getCell(row, c);
    x.fill = solid(TABLE.bar);
    x.border = { ...x.border, bottom: thin(REPORT.line) };
  }
  if (titleEnd > c1) ws.mergeCells(row, c1, row, titleEnd);
  const title = ws.getCell(row, c1);
  title.value = o.title;
  title.font = font(10, REPORT.navy, true);
  title.alignment = { vertical: 'middle', horizontal: 'left', indent: 1, shrinkToFit: true };
  if (pickCol - 1 > titleEnd + 1) ws.mergeCells(row, titleEnd + 1, row, pickCol - 1);
  const label = ws.getCell(row, titleEnd + 1);
  label.value = PICKER_LABEL;
  label.font = font(9, REPORT.muted);
  label.alignment = { vertical: 'middle', horizontal: 'right', shrinkToFit: true };
  // The picker: every cell of a merged picker gets the button's outline, since the programs draw only its outer edges.
  for (let c = pickCol; c <= c2; c++) ws.getCell(row, c).border = PICKER_BORDER;
  typeDropdown(ws.getCell(row, pickCol), o.type);
  if (c2 > pickCol) ws.mergeCells(row, pickCol, row, c2);
  return title;
}

/**
 * A section sheet's layout (owner, 3 Dec 2026, option 13A): every view's table on the left, all of one
 * width (`writeTable`), and its chart on the right in a card of `SHEET_CARD` columns that starts in
 * the same column for every view, after a narrow gap. The card's title bar sits on the view's heading
 * row and holds the Chart type picker (`cardBar`); the chart starts on the row below, the table's
 * head row. The ring takes the card's first three columns and the cell legend the last two (the
 * legend's names, then its figures, whose column the picker shares). The chart's figures sit in
 * hidden columns from R (three per view), and its switch helpers after them.
 */
const SHEET_CARD = [11, 11, 11, 24, 12];
/** The first column's width, a figure column's, and the gap between the table and the card. */
const SHEET_WIDTHS = { first: 34, figure: 16, gap: 2.5 };
/** The shortest a chart on a section sheet may be; a longer table makes its chart as tall as itself (owner, 3 Dec 2026: no big gaps between tables). */
const SHEET_CHART_ROWS = 10;
const SHEET_DATA = 18;
/** The first hidden column of the switch helpers: after the four views' three columns of figures. */
const SHEET_HELPERS = SHEET_DATA + 4 * 3;
/** The Organisation sheet opens with Monthly vs YTD (owner, 2 Dec 2026); the other sheets keep the menu's order. */
const SHEET_ORDER: Partial<Record<MisSectionKey, string[]>> = { org: ['mvy', 'composition', 'cost', 'contribution'] };

/** The "Chart type" a view's chart opens in: the type the export was asked for, and Column for the paired Monthly vs YTD bars. */
function switchTypeOf(m: SectionModel): SwitchType {
  const kind = m.chart.kind;
  return kind === 'pair' ? 'Column' : kind === 'donut' ? 'Donut' : kind === 'line' ? 'Line' : 'Bar';
}

/** A section sheet's switchable chart: its stacked layers, the helper columns it took, and the heading's switched ending. */
type SheetChart = {
  layers: SwitchLayer[];
  width: number;
  /** What the view's heading gets after its text, as a formula and as the text it gives for the picked type. */
  suffix: { formula: string; text: string };
  /**
   * True when every layer, not only Donut and Pie, keeps the left part of the box beside the cell
   * legend: Monthly vs YTD, whose legend names its two series for every type.
   */
  legendAlways: boolean;
};

/** Where a section sheet's cell legend goes: its name column (the figure column follows it) and the rows it may take. */
type SheetLegend = { col: number; firstRow: number; lastRow: number };

/** The slices a view's Donut and Pie draw instead of its own points (the profit walk: how revenue and other income were used). */
type SheetSlices = Array<{ label: string; value: number; tone: number; band?: Band }>;
/** The bars a view's Bar and Column draw instead of its own points (the profit walk: each step's own signed amount). */
type SheetBars = Array<{ label: string; value: number }>;

/**
 * Writes a view's chart figures into three hidden columns of its section sheet, starting at `col`
 * (row 2 the names, then one row per point), then the chart's switch helpers from `sw.helperCol`
 * (`./switch.ts`), and returns the layers of the switchable chart that plots them, opening in
 * `sw.chosen`. `m` is the view as the export draws it; `src` is the same view with figures that keep
 * every item (a donut's own figures leave out what is not above zero; its Donut and Pie layers drop
 * those by formula instead). The paired Monthly vs YTD view has two series: the month and the YTD
 * average, of which Pie draws the month only. `sw.slices`, when given, are what Donut and Pie draw
 * instead of the view's points, and `sw.bars` what Bar and Column draw; each is written into two
 * hidden columns before the helpers.
 *
 * It also writes the cell legend beside the Donut and Pie layers (owner, 3 Dec 2026: the slices show
 * only their share, so the names and figures sit in cells): each slice's name in its colour and its
 * share of the slices drawn (a margin's own value), by formulas that show only while Donut or Pie is
 * picked. Monthly vs YTD's legend names the rings with each item's two figures, and for the other
 * four types names its two series in their colours.
 */
function sectionSheetChart(
  sh: ExcelJS.Worksheet,
  sheet: string,
  m: SectionModel,
  src: SectionModel,
  col: number,
  sw: { typeCell: string; chosen: SwitchType; helperCol: number; legend: SheetLegend; slices?: SheetSlices | null; slicesTitle?: string; bars?: SheetBars | null },
): SheetChart | null {
  const c = src.chart;
  const title = chartTitleOf(m);
  let labels: string[];
  let values: number[][];
  let series: Array<{ name: string; nameCell?: { sheet: string; col: number; row: number }; color: string }>;
  let pointColors: string[];
  let pointTextColors: Array<string | undefined> = [];
  /** The colour of each point's name in the cell legend: its slice's colour, but the muted ink for a grey 'none' slice. */
  let legendColours: string[];
  let margin = false;
  if (c.kind === 'pair') {
    if (!c.items.length) return null;
    sh.getCell(2, col).value = m.viewLabel;
    sh.getCell(2, col + 1).value = c.aLabel;
    sh.getCell(2, col + 2).value = 'YTD avg';
    labels = c.items.map((i) => i.label);
    values = [c.items.map((i) => paise(i.a)), c.items.map((i) => paise(i.b))];
    series = [
      { name: c.aLabel, nameCell: { sheet, col: col + 1, row: 2 }, color: REPORT_SERIES[1] },
      { name: 'YTD avg', nameCell: { sheet, col: col + 2, row: 2 }, color: REPORT_SERIES[2] },
    ];
    pointColors = labels.map((_, i) => seriesColour(i));
    legendColours = pointColors;
  } else {
    const pts = chartPoints(src);
    if (!pts.length) return null;
    sh.getCell(2, col).value = m.viewLabel;
    sh.getCell(2, col + 1).value = title;
    labels = pts.map((p) => p.label);
    values = [pts.map((p) => paise(p.value))];
    series = [{ name: m.viewLabel, color: REPORT.navyMid }];
    pointColors = pts.map(pointColour);
    pointTextColors = pts.map((p) => pointText(p.band));
    legendColours = pts.map((p) => (p.band ? legendColour(p.band) : seriesColour(p.tone)));
    margin = c.format === 'pct';
  }
  labels.forEach((label, i) => {
    sh.getCell(3 + i, col).value = label;
    values.forEach((vs, k) => (sh.getCell(3 + i, col + 1 + k).value = vs[i]));
  });
  const n = labels.length;
  const t = sw.typeCell;
  const fmtOf = (v: number) => (margin ? MARGIN_FMT : moneyFormat(v));

  // The slices Donut and Pie draw: the view's own first series, or the slices given (written here).
  const own = {
    labels,
    values: values[0],
    colours: legendColours,
    fills: pointColors,
    texts: pointTextColors,
    labelCells: labels.map((_, i) => absRef(3 + i, col)),
    valueCells: labels.map((_, i) => absRef(3 + i, col + 1)),
  };
  let at = sw.helperCol;
  let slices = own;
  if (sw.slices?.length) {
    const given = sw.slices;
    sh.getCell(2, at).value = sw.slicesTitle ?? 'How revenue and other income were used';
    sh.getCell(2, at + 1).value = 'Amount';
    given.forEach((x, i) => {
      sh.getCell(3 + i, at).value = x.label;
      sh.getCell(3 + i, at + 1).value = paise(x.value);
    });
    slices = {
      labels: given.map((x) => x.label),
      values: given.map((x) => paise(x.value)),
      colours: given.map((x) => (x.band ? legendColour(x.band) : seriesColour(x.tone))),
      fills: given.map((x) => (x.band ? BAND_COLOURS[x.band] : seriesColour(x.tone))),
      texts: given.map((x) => pointText(x.band)),
      labelCells: given.map((_, i) => absRef(3 + i, at)),
      valueCells: given.map((_, i) => absRef(3 + i, at + 1)),
    };
    at += 2;
  }
  const roundSource: RoundSource | undefined =
    slices === own ? undefined : { labelCells: slices.labelCells, valueCells: [slices.valueCells], cached: { labels: slices.labels, values: [slices.values] }, formats: [slices.values.map(fmtOf)] };
  // The bars Bar and Column draw, signed, when they are not the view's own points (written here).
  let bars: { labels: string[]; values: number[]; labelCells: string[]; valueCells: string[] } | null = null;
  if (sw.bars?.length) {
    const given = sw.bars;
    sh.getCell(2, at).value = 'Each step';
    sh.getCell(2, at + 1).value = 'Amount';
    given.forEach((x, i) => {
      sh.getCell(3 + i, at).value = x.label;
      sh.getCell(3 + i, at + 1).value = paise(x.value);
    });
    bars = {
      labels: given.map((x) => x.label),
      values: given.map((x) => paise(x.value)),
      labelCells: given.map((_, i) => absRef(3 + i, at)),
      valueCells: given.map((_, i) => absRef(3 + i, at + 1)),
    };
    at += 2;
  }
  const barSource: RoundSource | undefined = bars
    ? { labelCells: bars.labelCells, valueCells: [bars.valueCells], cached: { labels: bars.labels, values: [bars.values] }, formats: [bars.values.map(fmtOf)] }
    : undefined;
  const helpers = writeSwitchHelpers(sh, {
    sheet,
    typeCell: t,
    chosen: sw.chosen,
    labelCells: labels.map((_, i) => absRef(3 + i, col)),
    valueCells: values.map((_, k) => labels.map((_, i) => absRef(3 + i, col + 1 + k))),
    cached: { labels, values },
    at: { col: at, row: 3 },
    // Each point keeps its own format, so a negative amount's label shows its minus sign.
    formats: values.map((vs) => vs.map(fmtOf)),
    roundSource,
    barSource,
  });
  const roundPicked = sw.chosen === 'Donut' || sw.chosen === 'Pie';
  const barPicked = sw.chosen === 'Bar' || sw.chosen === 'Column';
  // The figures Bar and Column label: the bar source's signed amounts when there is one.
  const barValues = bars ? [bars.values] : values;
  const layers = switchCharts({
    chosen: sw.chosen,
    categoriesRef: helpers.categoriesRef,
    categories: bars && barPicked ? bars.labels : labels,
    values: switchedValues(sw.chosen, roundSource && roundPicked ? [slices.values] : bars && barPicked ? barValues : values),
    series: series.map((x, k) => ({ ...x, valuesRef: helpers.valuesRef[k] })),
    pointColors,
    pointTextColors,
    numFmt: margin ? MARGIN_FMT : moneyFormat(0),
    labelsFromCells: true,
    negativePoints: barValues.map((vs) => vs.flatMap((v, i) => (v < 0 ? [i] : []))),
    ...(roundSource ? { roundCategories: slices.labels, roundPointColors: slices.fills, roundPointTextColors: slices.texts } : {}),
    sliceValues: slices.values,
    // A margin view's own points are labelled with their margins; slices of its own (margin ranges) with their shares.
    valueLabelsOnSlices: margin && slices === own,
    topDown: true,
  });

  // The cell legend, beside the Donut and Pie layers.
  const quote = (text: string) => `"${text.replace(/"/g, '""')}"`;
  const roundWhen = `OR(${t}="Donut",${t}="Pie")`;
  const L = sw.legend;
  const room = L.lastRow - L.firstRow + 1;
  const legendCell = (row: number, figure: boolean, value: ExcelJS.CellValue, colour: string, o: { bold?: boolean; fmt?: string } = {}) => {
    const x = sh.getCell(row, L.col + (figure ? 1 : 0));
    x.value = value;
    x.font = font(8, colour, o.bold);
    x.alignment = figure ? { vertical: 'middle', horizontal: 'right' } : { vertical: 'middle', horizontal: 'left', indent: 1, shrinkToFit: true };
    if (o.fmt) x.numFmt = o.fmt;
  };
  if (c.kind === 'pair') {
    // The month's line, the YTD average's line, then per item its name with the month's figure and,
    // under it, the YTD average's (Donut only): blue for the month and purple for the YTD average,
    // as the two series are drawn. For Bar, Column, Line and Area only the two series lines show.
    const [a, b] = values;
    const aCell = (i: number) => absRef(3 + i, col + 1);
    const bCell = (i: number) => absRef(3 + i, col + 2);
    const bRange = `${bCell(0)}:${bCell(n - 1)}`;
    const items = Math.max(0, Math.min(n, Math.floor((room - 2) / 2)));
    const first = L.firstRow + Math.max(0, Math.floor((room - 2 - 2 * items) / 2));
    const outer = b.some((v) => v > 0);
    const inner = `● Inner ring: ${c.aLabel}`;
    legendCell(
      first,
      false,
      {
        formula: `IF(${t}="Donut",${quote(inner)},IF(${t}="Pie",${quote(`● ${c.aLabel}`)},${quote(`■ ${c.aLabel}`)}))`,
        result: sw.chosen === 'Donut' ? inner : sw.chosen === 'Pie' ? `● ${c.aLabel}` : `■ ${c.aLabel}`,
      },
      REPORT_SERIES[1],
      { bold: true },
    );
    legendCell(
      first + 1,
      false,
      {
        formula: `IF(${t}="Donut",IF(COUNTIF(${bRange},">0")>0,"● Outer ring: YTD avg",""),IF(${t}="Pie","","■ YTD avg"))`,
        result: sw.chosen === 'Donut' ? (outer ? '● Outer ring: YTD avg' : '') : sw.chosen === 'Pie' ? '' : '■ YTD avg',
      },
      REPORT_SERIES[2],
      { bold: true },
    );
    for (let i = 0; i < items; i++) {
      const r = first + 2 + 2 * i;
      const label = absRef(3 + i, col);
      const drawn = sw.chosen === 'Pie' ? a[i] > 0 : sw.chosen === 'Donut' ? a[i] > 0 || b[i] > 0 : false;
      legendCell(
        r,
        false,
        { formula: `IF(OR(AND(${t}="Pie",${aCell(i)}>0),AND(${t}="Donut",OR(${aCell(i)}>0,${bCell(i)}>0))),"● "&${label},"")`, result: drawn ? `● ${labels[i]}` : '' },
        pointColors[i],
        { bold: true },
      );
      legendCell(r, true, { formula: `IF(AND(${roundWhen},${aCell(i)}>0),${aCell(i)},"")`, result: (roundPicked && a[i] > 0 ? a[i] : '') as never }, REPORT_SERIES[1], { fmt: moneyFormat(a[i]) });
      legendCell(r + 1, true, { formula: `IF(AND(${t}="Donut",${bCell(i)}>0),${bCell(i)},"")`, result: (sw.chosen === 'Donut' && b[i] > 0 ? b[i] : '') as never }, REPORT_SERIES[2], {
        fmt: moneyFormat(b[i]),
      });
    }
  } else {
    // One row per slice, the rows centred beside the chart. A slice not above zero is not drawn, so
    // its row stays empty; its colour stays with its position, as the slice's does.
    const k = Math.min(slices.labels.length, room);
    const first = L.firstRow + Math.max(0, Math.floor((room - k) / 2));
    const range = `${slices.valueCells[0]}:${slices.valueCells[slices.valueCells.length - 1]}`;
    const positives = slices.values.reduce((sum, v) => sum + Math.max(0, v), 0);
    for (let i = 0; i < k; i++) {
      const v = slices.valueCells[i];
      const drawn = roundPicked && slices.values[i] > 0;
      const shows = (then: string) => `IF(AND(${roundWhen},ISNUMBER(${v})),IF(${v}>0,${then},""),"")`;
      legendCell(first + i, false, { formula: shows(`"● "&${slices.labelCells[i]}`), result: drawn ? `● ${slices.labels[i]}` : '' }, slices.colours[i], { bold: true });
      if (margin && slices === own) legendCell(first + i, true, { formula: shows(v), result: (drawn ? slices.values[i] : '') as never }, REPORT.muted, { fmt: MARGIN_FMT });
      else legendCell(first + i, true, { formula: shows(`${v}/SUMIF(${range},">0")`), result: (drawn ? slices.values[i] / positives : '') as never }, REPORT.muted, { fmt: '0.00%' });
    }
  }

  // The heading says when a picked type leaves something out: Donut and Pie draw only the items
  // above zero, and Pie draws only the first series (the month, on Monthly vs YTD).
  const first = `${slices.valueCells[0]}:${slices.valueCells[slices.valueCells.length - 1]}`;
  const all = `${absRef(3, col + 1)}:${absRef(2 + n, col + values.length)}`;
  const POSITIVE = ' · positive items only';
  const positive =
    values.length > 1
      ? `IF(OR(AND(${t}="Donut",COUNTIF(${all},"<0")>0),AND(${t}="Pie",COUNTIF(${first},"<0")>0)),${quote(POSITIVE)},"")`
      : `IF(AND(${roundWhen},COUNTIF(${first},"<0")>0),${quote(POSITIVE)},"")`;
  const monthOnly = c.kind === 'pair' ? ` · ${c.aLabel} only` : null;
  const negative = (vs: number[]) => vs.some((v) => v < 0);
  const dropsNegatives = sw.chosen === 'Donut' ? (roundSource ? negative(slices.values) : values.some(negative)) : sw.chosen === 'Pie' ? negative(slices.values) : false;
  return {
    layers,
    width: at - sw.helperCol + helpers.width,
    suffix: {
      formula: monthOnly ? `IF(${t}="Pie",${quote(monthOnly)},"")&${positive}` : positive,
      text: `${monthOnly && sw.chosen === 'Pie' ? monthOnly : ''}${dropsNegatives ? POSITIVE : ''}`,
    },
    legendAlways: c.kind === 'pair',
  };
}

/**
 * What a view's chart on an MIS card plots: one label and figure per point (margins as 67.97), and
 * for the paired Monthly vs YTD view a second series, the YTD average. A view drawn as a donut plots
 * the same view's bar figures instead, which keep the items that are not above zero.
 *
 * Every chart offers all six types, Donut, Pie, Bar, Column, Line and Area (owner, 3 Dec 2026), and
 * each MIS card's chart is one stack of six layers per view. The awkward cases:
 * - Figures that can be below zero (the profit walk, EBITDA by client or service line, any view):
 *   Donut and Pie draw only the items above zero (`./switch.ts`), never absolute values, and the
 *   title above the chart adds " · positive items only" while Donut or Pie is picked on such a view.
 *   Bar, Column, Line and Area draw the signed figures, each label in the format `moneyFormat` gives
 *   its own size and sign, so a negative keeps its minus sign.
 * - The profit walk's Donut and Pie show how revenue and other income were used (`uses`): direct
 *   costs, overheads, depreciation and interest, tax and PAT. A loss leaves PAT out, and the title
 *   says so as above. Slicing the walk's running totals would mean nothing.
 * - Monthly vs YTD: Donut draws two rings (the month inside, the YTD average outside, named in a key
 *   under the chart), Pie the month only (the title adds " · Nov-26 only"), and Bar, Column, Line and
 *   Area both series.
 * - Margins: Donut and Pie slices are sized by the margins and labelled with each margin, not a share;
 *   Line and Area show the margins as percentages.
 */
type CardPlot = {
  labels: string[];
  a: number[];
  b: number[] | null;
  aLabel: string;
  margin: boolean;
  colours: string[];
  /** Per point, its performance band on a banded section (undefined elsewhere), which sets its colour. */
  bands: Array<Band | undefined>;
  /**
   * What Donut and Pie draw instead of the view's points: the profit walk's uses of revenue, or on the
   * Client and Service line sections the view's own donut (each item's share, the six biggest and
   * Others; the margin ranges of a Profitability % view), with each slice's colour key.
   */
  uses: { labels: string[]; values: number[]; bands?: Array<Band | undefined> } | null;
  /** The profit walk's own signed step amounts, which its Bar and Column draw; `a` is its running total. */
  steps: number[] | null;
};

/** The walk's step names written out, as the P&L table writes them. */
const USE_NAMES: Record<string, string> = { Direct: 'Direct costs', 'Dep + Int': 'Depreciation + Interest' };

function cardPlot(s: MisSnapshot, key: MisSectionKey, view: string, m: SectionModel): CardPlot {
  const src = m.chart.kind === 'donut' ? sectionModel(s, key, view, 'bar') : banded(s, key, view, m);
  const c = src.chart;
  if (src.empty) return { labels: [], a: [], b: null, aLabel: m.viewLabel, margin: false, colours: [], bands: [], uses: null, steps: null };
  if (c.kind === 'pair')
    return {
      labels: c.items.map((i) => i.label),
      a: c.items.map((i) => paise(i.a)),
      b: c.items.map((i) => paise(i.b)),
      aLabel: c.aLabel,
      margin: false,
      colours: c.items.map((_, i) => seriesColour(i)),
      bands: [],
      uses: null,
      steps: null,
    };
  // The walk, as its natural line: Line and Area draw its running total, Bar and Column each step's
  // own signed amount, and Donut and Pie every step that took something away, then what was left (PAT).
  const line = sectionModel(s, key, view, 'line');
  const walk = line.chart;
  const steps = walk.kind === 'line' && !walk.plain ? walk.steps : null;
  const pts = chartPoints(steps ? line : src);
  const last = steps?.[steps.length - 1];
  const named = (label: string) => USE_NAMES[label] ?? label;
  const uses =
    steps && last ? [...steps.filter((st) => st.kind !== 'total' && st.value < 0).map((st) => ({ label: named(st.label), value: -st.value })), { label: last.label, value: last.value }] : null;
  // The Client and Service line views: Donut and Pie draw the view's own donut (owner, 10 Dec 2026).
  const ring = key === 'org' ? null : sectionModel(s, key, view, 'donut').chart;
  const own = ring?.kind === 'donut' && ring.items.length ? ring.items : null;
  return {
    labels: pts.map((p) => p.label),
    a: pts.map((p) => paise(p.value)),
    b: null,
    aLabel: m.viewLabel,
    margin: (c.kind === 'bar' || c.kind === 'line') && c.format === 'pct',
    colours: pts.map(pointColour),
    bands: pts.map((p) => p.band),
    uses: uses
      ? { labels: uses.map((u) => u.label), values: uses.map((u) => paise(u.value)) }
      : own
        ? { labels: own.map((i) => i.label), values: own.map((i) => paise(i.value)), bands: own.map((i) => i.band) }
        : null,
    steps: steps ? steps.map((st) => paise(st.value)) : null,
  };
}

/** What a view's Donut and Pie draw on an MIS card: the walk's uses of revenue, or the view's own points (with their bands). */
const roundOf = (p: CardPlot): { labels: string[]; values: number[]; bands: Array<Band | undefined> } =>
  p.uses ? { labels: p.uses.labels, values: p.uses.values, bands: p.uses.bands ?? [] } : { labels: p.labels, values: p.a, bands: p.bands };
/** True when Donut and Pie label each slice with its own margin: a margin view drawn from its own points, not from slices of its own. */
const marginSlices = (p: CardPlot) => p.margin && !p.uses;

/** Reads a logo for the header; a missing file leaves the logo out rather than failing the export. */
function logoPng(...parts: string[]): Uint8Array | null {
  try {
    return new Uint8Array(readFileSync(path.join(process.cwd(), 'public', ...parts)));
  } catch {
    return null;
  }
}

/**
 * A view's table as the MIS sheet shows it: the rows as text, or what to upload. The notes under a
 * table are long and a row is shared by the three sections side by side, so they are left to the
 * section sheets, where each table has the full width.
 */
function linesOf(m: SectionModel): Array<{ cells: string[]; kind: string; band?: Band }> {
  return m.empty ? [{ cells: [m.empty], kind: 'note' }] : m.rows.map((tr) => ({ cells: spread(tr.cells.map((c) => cellText(c))), kind: tr.kind ?? '', ...(tr.band ? { band: tr.band } : {}) }));
}

/**
 * A row of a table narrower than the section's seven columns, with its first cell kept on the left
 * and the others moved to the right edge, so a three-column table spans the card as in the PDF.
 */
function spread(cells: string[]): string[] {
  if (cells.length >= BLOCK || cells.length < 2) return cells;
  return [cells[0], ...Array<string>(BLOCK - cells.length).fill(''), ...cells.slice(1)];
}

/**
 * A view's rows stretched to `length` rows with its total on the last one (owner, 3 Dec 2026: the
 * totals of the three tables side by side sit on one line, and a shorter table keeps its ruled rows
 * empty above its total instead of ending early). The trailing total rows move to the end; blank
 * rows fill the gap between the body and them. A view with no total simply ends in blank rows.
 * The rule itself is `padToTotals`, which the PDF uses too.
 */
function paddedLines(m: SectionModel, length: number): Array<{ cells: string[]; kind: string; band?: Band }> {
  return padToTotals<{ cells: string[]; kind: string; band?: Band }>(linesOf(m), length, (l) => l.kind === 'total', () => ({ cells: [] as string[], kind: '' }));
}

/** A view's head on the MIS sheet, spread like its rows. */
const headOf = (m: SectionModel): string[] => (m.empty ? [] : spread(m.head));

/**
 * Conditional formats that colour a cell's text by a performance band held in another cell (`bandRef`,
 * column absolute and row relative, for the first row of the range): navy, orange, red, and for a
 * row with no band the band grey (`legend`: the muted ink, since a name in light grey is hard to read).
 */
function bandFontRules(bandRef: string, legend = false): ExcelJS.ConditionalFormattingRule[] {
  return (Object.keys(BAND_COLOURS) as Band[]).map((b, i) => ({
    type: 'expression',
    priority: i + 1,
    formulae: [`${bandRef}="${b}"`],
    style: { font: { color: { argb: argbOf(legend ? legendColour(b) : BAND_COLOURS[b]) } } },
  }));
}

/** A band's colour for a legend's text: the band's own, but the muted ink for 'none', whose light grey is hard to read as text. */
const legendColour = (band: Band) => (BAND_TEXT[band] === 'FFFFFF' ? BAND_COLOURS[band] : REPORT.muted);

/** The small white glyph on each band's orange icon cell, standing in for the PDF's icons. */
const BAND_GLYPH: Record<MisSectionKey, string> = { org: '▮▮▮', clients: '●', lines: '◆' };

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
    pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 1, paperSize: 9, margins: { left: 0.25, right: 0.25, top: 0.3, bottom: 0.3, header: 0.15, footer: 0.15 } },
    properties: { defaultRowHeight: 16 },
  });
  GRID.widths.forEach((w, i) => (ws.getColumn(i + 1).width = w));
  const { blocks, tiles } = GRID;
  const left = blocks[0].pad;
  const right = blocks[2].end;

  // Every section's four views first, so the three cards can share the longest table's height.
  const sections = SECTION_KEYS.map((key: MisSectionKey) => {
    const options = visibleViewOptions(key, s.hiddenViews) as Array<{ key: string; label: string }>;
    const all = options.map((o) => sectionModel(s, key, o.key, chosen[key]));
    const cur = Math.max(
      0,
      options.findIndex((o) => o.key === views[key]),
    );
    return { key, options, all, cur };
  });
  // One table length for all three sections and all their views, so every total sits on the same row.
  const maxRows = Math.max(1, ...sections.flatMap((x) => x.all.map((m) => linesOf(m).length)));
  const cardEnd = HEAD_ROW + maxRows + 1;
  const NOTES = cardEnd + 2;
  const TAG = NOTES + 1;
  const FOOT = NOTES + 6;

  const box = (r1: number, c1: number, r2: number, c2: number, hex: string) => {
    for (let r = r1; r <= r2; r++) for (let c = c1; c <= c2; c++) ws.getCell(r, c).fill = solid(hex);
  };
  /** A thin outline around a card, added to whatever borders its edge cells already have. */
  const outline = (r1: number, c1: number, r2: number, c2: number) => outlineCells(ws, r1, c1, r2, c2);
  const put = (
    r: number,
    c1: number,
    c2: number,
    value: ExcelJS.CellValue,
    o: { bold?: boolean; right?: boolean; center?: boolean; color?: string; size?: number; fill?: string; wrap?: boolean; top?: boolean } = {},
  ) => {
    if (c2 > c1) ws.mergeCells(r, c1, r, c2);
    const cell = ws.getCell(r, c1);
    cell.value = value;
    cell.font = font(o.size ?? 10, o.color ?? REPORT.ink, o.bold);
    cell.alignment = { vertical: o.top ? 'top' : 'middle', horizontal: o.center ? 'center' : o.right ? 'right' : 'left', indent: o.center ? 0 : 1, wrapText: o.wrap };
    if (o.fill) for (let c = c1; c <= c2; c++) ws.getCell(r, c).fill = solid(o.fill);
    return cell;
  };

  // The pale page under the white cards.
  box(1, 1, FOOT, LAST, REPORT.page);
  const heights: Record<number, number> = {
    1: 8,
    [ROW.title]: 30,
    [ROW.client]: 18,
    [ROW.version]: 15,
    [ROW.missing]: 14,
    6: 6,
    [ROW.tileLabel]: 17,
    [ROW.tileValue]: 26,
    [ROW.tileChange]: 17,
    10: 8,
  };
  Object.assign(heights, {
    [ROW.band]: 24,
    [ROW.view]: 24,
    [ROW.chart]: 21,
    [TABLE_TITLE]: 22,
    [HEAD_ROW]: 28,
    [cardEnd]: 8,
    [cardEnd + 1]: 8,
    [NOTES]: 6,
    [TAG]: 18,
    [TAG + 1]: 19,
    [TAG + 2]: 19,
    [NOTES + 4]: 6,
    [NOTES + 5]: 6,
    [FOOT]: 14,
  });
  for (const [r, h] of Object.entries(heights)) ws.getRow(Number(r)).height = h;

  // Rows 2–5: the logos (placed after the cells are written), the title, the client and the version on
  // the left; on the right, behind an orange rule, the month, the period, the YTD and what YTD misses.
  const images: ImagePlacement[] = [];
  const sbc = logoPng('sbc-logo-light.png');
  const vcfo = logoPng('client-portal', 'vcfo-logo-on-white.png');
  if (sbc) images.push({ sheet: MIS, png: sbc, from: anchorAt(22, 1, 4), width: 132, height: 39, name: 'SBC' });
  if (vcfo) images.push({ sheet: MIS, png: vcfo, from: anchorAt(22 + 132 + 26, 1, 8), width: 127, height: 39, name: 'VCFO Suite' });
  const titleCol = blocks[0].table[3];
  const titleEnd = blocks[1].table[4];
  put(ROW.title, titleCol, titleEnd, 'Monthly MIS Dashboard', { size: 20, bold: true, color: REPORT.navy });
  put(ROW.client, titleCol, titleEnd, s.orgName, { size: 12, bold: true, color: REPORT.navyMid });
  const status = opts.version ?? reportStatusLabel(s.month, s.report);
  if (status) put(ROW.version, titleCol, titleEnd, status, { size: 8.5, bold: Boolean(s.report), color: s.report && s.report.state !== 'closed' ? REPORT.orange : REPORT.muted });
  const ytd = s.ytd;
  const infoCol = blocks[2].table[3];
  put(ROW.title, infoCol, right, monthLong(s.month), { size: 14, bold: true, color: REPORT.navy });
  put(ROW.client, infoCol, right, `Period: ${periodRange(s.month)}`, { size: 9 });
  put(ROW.version, infoCol, right, `${ytd ? `YTD: ${periodRange(ytd.from, ytd.to)}  |  ` : ''}Currency: INR (₹)`, { size: 9 });
  const missing = ytd ? ytdNote(ytd) : null;
  if (missing) put(ROW.missing, infoCol, right, missing, { size: 8, color: REPORT.danger });
  for (let r = ROW.title; r <= (missing ? ROW.missing : ROW.version); r++) ws.getCell(r, infoCol).border = { left: { style: 'medium', color: { argb: argbOf(REPORT.orange) } } };

  // Rows 7–9: the five KPI tiles, each with its orange icon cell and the change against last month.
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
  const tileList: Array<{ label: string; icon: string; value: string; ch: { text: string; tone: string }; negative?: boolean; how: string }> = [
    { label: 'Revenue', icon: '₹', value: money(k.revenue), ch: amountChange(k.revenue, p?.revenue), how: 'Revenue: income from operations for the month, from the trial balance.' },
    { label: 'EBITDA', icon: 'E', value: money(k.ebitda), ch: amountChange(k.ebitda, p?.ebitda), negative: k.ebitda < 0, how: 'EBITDA = Revenue − Direct costs − Overheads.' },
    { label: 'EBITDA %', icon: '%', value: pct(k.ebitdaPct, 2), ch: marginChange, how: 'EBITDA % = EBITDA ÷ Revenue. The change is in percentage points against last month.' },
    { label: 'PAT', icon: 'P', value: money(k.pat), ch: amountChange(k.pat, p?.pat), negative: k.pat < 0, how: 'PAT = EBITDA + Other income − Depreciation − Interest − Tax.' },
    {
      label: 'Cash & Bank',
      icon: 'B',
      value: money(k.cashClosing),
      ch: amountChange(k.cashClosing, p?.cashClosing),
      how: 'Cash & Bank: the closing balance of the cash and bank ledgers at the month end.',
    },
  ];
  tileList.forEach((t, i) => {
    const { icon, end } = tiles[i];
    box(ROW.tileLabel, icon, ROW.tileChange, end, REPORT.card);
    put(ROW.tileLabel, icon + 1, end, t.label, { size: 9, bold: true, color: REPORT.navy });
    // Clicking the figure says how it is worked out (an input message, not a cell note).
    explain(put(ROW.tileValue, icon + 1, end, t.value, { size: 15, bold: true, color: t.negative ? REPORT.danger : REPORT.navy }), t.label, t.how);
    put(ROW.tileChange, icon + 1, end, t.ch.text, { size: 8.5, bold: true, color: t.ch.tone });
    put(ROW.tileValue, icon, icon, t.icon, { size: 12, bold: true, color: 'FFFFFF', fill: REPORT.orange, center: true });
    outline(ROW.tileLabel, icon, ROW.tileChange, end);
  });

  // The three sections, side by side, each a white card under its navy band.
  const charts: ChartPlacement[] = [];
  const ref = (r: number, c: number) => `$${colLetter(c)}$${r}`;

  sections.forEach(({ key, options, all, cur }, b) => {
    const { pad, table, end } = blocks[b];
    const t0 = table[0];
    const t1 = table[BLOCK - 1];
    const base = DATA + b * SEC_W;
    box(ROW.view, pad, cardEnd, end, REPORT.card);
    // What each view's chart plots (`cardPlot`), and how many points the longest view has.
    const plots = options.map((o, v) => cardPlot(s, key, o.key, all[v]));
    const n = Math.max(1, ...plots.map((p) => Math.max(p.labels.length, roundOf(p).labels.length)));

    // The figures of all four views, in hidden columns: row 1 the titles, row 2 the head, then rows.
    all.forEach((m, v) => {
      const vc = base + v * VIEW_W;
      ws.getCell(1, vc).value = m.tableTitle;
      ws.getCell(1, vc + 8).value = chartTitleOf(m);
      // A banded view's rule line, which the card shows under its chart while the view is on screen.
      ws.getCell(1, vc + 7).value = m.bands ? bandRuleText(m.bands) : '';
      const head = headOf(m);
      for (let i = 0; i < BLOCK; i++) ws.getCell(2, vc + i).value = head[i] ?? '';
      const lines = paddedLines(m, maxRows);
      for (let r = 0; r < maxRows; r++) {
        for (let i = 0; i < BLOCK; i++) ws.getCell(3 + r, vc + i).value = lines[r]?.cells[i] ?? '';
        ws.getCell(3 + r, vc + 7).value = lines[r]?.kind ?? '';
        ws.getCell(3 + r, vc + 14).value = lines[r]?.band ?? '';
      }
      // The chart's labels and figures: the month (or the only series), then the YTD average.
      const p = plots[v];
      for (let i = 0; i < n; i++) {
        ws.getCell(3 + i, vc + 8).value = p.labels[i] ?? '';
        ws.getCell(3 + i, vc + 9).value = p.a[i] ?? { error: '#N/A' };
        ws.getCell(3 + i, vc + 10).value = p.b?.[i] ?? { error: '#N/A' };
      }
      // What its Donut and Pie draw (the walk's uses of revenue, or its own points), and the walk's own
      // signed steps, which its Bar and Column draw.
      const r = roundOf(p);
      for (let i = 0; i < n; i++) {
        ws.getCell(3 + i, vc + 11).value = r.labels[i] ?? '';
        ws.getCell(3 + i, vc + 12).value = r.values[i] ?? { error: '#N/A' };
        ws.getCell(3 + i, vc + 13).value = p.steps?.[i] ?? { error: '#N/A' };
        ws.getCell(3 + i, vc + 15).value = r.bands[i] ?? '';
      }
    });
    // The view's labels for the dropdown, and which one is picked.
    const sw = base + SWITCH;
    options.forEach((o, v) => (ws.getCell(2 + v, sw + 3).value = o.label));
    const dropdown = ref(ROW.view, table[1]);
    // The list holds only the section's visible views, so a section that shows two views (the
    // Organisation level, owner, 10 Dec 2026) has no blank entries in its dropdown.
    const listRange = `${ref(2, sw + 3)}:${ref(1 + options.length, sw + 3)}`;
    const idxCell = ws.getCell(1, sw + 3);
    idxCell.value = { formula: `MATCH(${dropdown},${listRange},0)`, result: cur + 1 };
    const idx = ref(1, sw + 3);
    /** The picked view's cell. Text cells end in `&""`, so an empty one stays empty instead of showing 0. */
    const pick = (r: number, offset: number, result: ExcelJS.CellValue, text = true): ExcelJS.CellValue => ({
      formula: `CHOOSE(${idx},${[0, 1, 2, 3].map((v) => ref(r, base + v * VIEW_W + offset)).join(',')})${text ? '&""' : ''}`,
      result: result as never,
    });
    // The switched chart data (labels, the month or only series, the YTD average) and title.
    const now = plots[cur];
    ws.getCell(1, sw).value = pick(1, 8, chartTitleOf(all[cur]));
    for (let i = 0; i < n; i++) {
      ws.getCell(3 + i, sw).value = pick(3 + i, 8, now.labels[i] ?? '');
      ws.getCell(3 + i, sw + 1).value = pick(3 + i, 9, now.a[i] ?? { error: '#N/A' }, false);
      ws.getCell(3 + i, sw + 2).value = pick(3 + i, 10, now.b?.[i] ?? { error: '#N/A' }, false);
      ws.getCell(3 + i, sw + 6).value = pick(3 + i, 11, roundOf(now).labels[i] ?? '');
      ws.getCell(3 + i, sw + 7).value = pick(3 + i, 12, roundOf(now).values[i] ?? { error: '#N/A' }, false);
      // Each slice's band, which colours its name in the legend beside Donut and Pie.
      ws.getCell(3 + i, sw + 9).value = pick(3 + i, 15, roundOf(now).bands[i] ?? '');
    }
    // Each table row's band, which draws the dot before its name.
    const nowLines = paddedLines(all[cur], maxRows);
    for (let r = 0; r < maxRows; r++) ws.getCell(3 + r, sw + 8).value = pick(3 + r, 14, nowLines[r]?.band ?? '');

    // The band: an orange icon cell, then the section's name in white on navy over an orange rule.
    put(ROW.band, pad, pad, BAND_GLYPH[key], { size: 9, bold: true, color: 'FFFFFF', fill: REPORT.orange, center: true });
    put(ROW.band, pad + 1, end, `Profitability – ${SECTION_TITLES[key].replace(' level', ' Level')}`, { size: 12, bold: true, color: 'FFFFFF', fill: REPORT.navy });
    for (let c = pad; c <= end; c++) ws.getCell(ROW.band, c).border = { bottom: { style: 'medium', color: { argb: argbOf(REPORT.orange) } } };

    // Under the band, the view's name is itself the dropdown: a pale pill with a ▾ after the name
    // (added by the number format, so the cell's value stays the view's label for MATCH).
    // It is drawn as the app draws its menu (owner, 2 Dec 2026): the words "Chart view", then a white
    // box with a grey outline holding the view's name and a ▾ after it. The ▾ comes from the number
    // format, so the cell's value stays the label for MATCH.
    put(ROW.view, t0, t0, 'Chart view', { size: 9, bold: true, color: REPORT.muted });
    const ddEnd = table[3];
    const dd = put(ROW.view, table[1], ddEnd, options[cur].label, { size: 10, bold: true, color: REPORT.navy, fill: 'FFFFFF' });
    dd.numFmt = '@"   ▾"';
    // Every cell of the merged box gets the whole outline: the programs draw only its outer edges.
    for (let c = table[1]; c <= ddEnd; c++) ws.getCell(ROW.view, c).border = { top: thin(REPORT.muted), bottom: thin(REPORT.muted), left: thin(REPORT.muted), right: thin(REPORT.muted) };
    dd.dataValidation = {
      type: 'list',
      allowBlank: false,
      formulae: [listRange],
      showErrorMessage: true,
      errorTitle: 'Chart view',
      error: 'Pick one of the views in the list.',
      showInputMessage: true,
      promptTitle: 'Chart view',
      prompt: 'Click the arrow to pick another view. The chart and the table below follow it.',
    };
    // The Chart type picker sits in the chart card's title bar (owner, 3 Dec 2026, option 14A), drawn
    // below with the title: it opens in the type the export was asked for and redraws the chart as a
    // Donut, Pie, Bar, Column, Line or Area. The chart type and the chart view combine: the view picks
    // the figures, the type the drawing. Both boxes stay editable on the protected sheet.
    const type = switchTypeOf(all[cur]);
    dd.protection = { locked: false };
    const T = ref(ROW.chart, table[5]);

    // Which kind of view is on screen: 1 an amount view, 2 a margin view, 3 the paired Monthly vs YTD.
    const kindOf = (v: number) => (plots[v].b ? 3 : marginSlices(plots[v]) ? 2 : 1);
    const flag = ref(1, sw + 4);
    ws.getCell(1, sw + 4).value = { formula: `CHOOSE(${idx},${options.map((_, v) => kindOf(v)).join(',')})`, result: kindOf(cur) };
    const pair = plots.find((p) => p.b) ?? null;
    const rowsOf = (c: number) => `${ref(3, c)}:${ref(2 + n, c)}`;
    const quote = (text: string) => `"${text.replace(/"/g, '""')}"`;
    const below = (xs: number[] | null | undefined) => (xs ?? []).some((x) => x < 0);
    /** Per view, whether Donut and Pie leave an item out: one below zero among what they draw (`cardPlot`). */
    const dropsPie = plots.map((p) => below(roundOf(p).values));
    const dropsDonut = plots.map((p, v) => dropsPie[v] || (!p.uses && below(p.b)));
    const choose = (flags: boolean[]) => `CHOOSE(${idx},${flags.map((f) => (f ? 'TRUE' : 'FALSE')).join(',')})`;

    // The chart's title sits in a cell above the chart and says what the picked type leaves out:
    // Donut and Pie draw only the items above zero, and Pie only the month of Monthly vs YTD.
    const POSITIVE = ' · positive items only';
    const positive = `IF(OR(AND(${T}="Donut",${choose(dropsDonut)}),AND(${T}="Pie",${choose(dropsPie)})),${quote(POSITIVE)},"")`;
    const monthOnly = pair ? ` · ${pair.aLabel} only` : '';
    const suffix = pair ? `IF(AND(${T}="Pie",${flag}=3),${quote(monthOnly)},"")&${positive}` : positive;
    const drops = (type === 'Donut' && dropsDonut[cur]) || (type === 'Pie' && dropsPie[cur]);
    const titleText = `${chartTitleOf(all[cur])}${type === 'Pie' && now.b ? monthOnly : ''}${drops ? POSITIVE : ''}`;
    // The chart card: its title bar (the title, "▸ Change chart" and the picker), then the chart in a thin outline.
    // The card's top edge is left to the bar's fill, so the Chart view box above keeps its own bottom line.
    outlineCells(ws, ROW.chart, t0, ROW.chart + CHART_ROWS - 1, t1, REPORT.line, true);
    cardBar(ws, { row: ROW.chart, c1: t0, c2: t1, titleEnd: table[3], pickCol: table[5], title: { formula: `${ref(1, sw)}&${suffix}`, result: titleText }, type });

    // One stack of six layers per view (`cardPlot`), so each layer's ranges hold exactly that view's
    // points. A stack reads gate cells that hold its view's labels and figures only while the view is
    // on screen (#N/A otherwise), then its switch helpers (`./switch.ts`), so of all the card's layers
    // only the picked type of the view on screen draws anything. Every layer sits in the same box
    // under the title (with a row left for the Monthly vs YTD key). Donut and Pie keep the card's left
    // part, beside the legend drawn in cells; the other layers take the full width.
    // On this sheet a slice's colour follows its position, so the legend's colours fit every view;
    // a banded slice takes its band's colour instead, and the legend follows it by a conditional format.
    // A section with a banded view keeps the card's last row (above Monthly vs YTD's key, if any) for
    // the line that says how the bands were set.
    const legendAt = table[4];
    const bandedSection = all.some((m) => m.bands);
    const ruleRow = bandedSection ? ROW.chart + CHART_ROWS - 1 - (pair ? 1 : 0) : null;
    const bottom = ROW.chart - 1 + CHART_ROWS - (pair ? 1 : 0) - (ruleRow ? 1 : 0);
    const flat: ChartPlacement[] = [];
    const round: ChartPlacement[] = [];
    const slices = Array.from({ length: n }, (_, i) => seriesColour(i));
    // The gates and switch helpers of each view's stack follow the switched columns (sw to sw + 9).
    let col = sw + 10;
    plots.forEach((p, v) => {
      if (!p.labels.length) return;
      const on = v === cur;
      const vc = base + v * VIEW_W;
      const when = `${idx}=${v + 1}`;
      const series = p.b ? [p.a, p.b] : [p.a];
      const gate = col;
      col += 1 + series.length;
      p.labels.forEach((label, i) => {
        ws.getCell(3 + i, gate).value = { formula: `IF(${when},${ref(3 + i, vc + 8)},"")`, result: on ? label : '' };
        series.forEach((xs, k) => (ws.getCell(3 + i, gate + 1 + k).value = { formula: `IF(${when},${ref(3 + i, vc + 9 + k)},NA())`, result: on ? xs[i] : { error: '#N/A' } }));
      });
      // The walk's Donut and Pie read its uses of revenue instead, gated the same way.
      const r = roundOf(p);
      let roundSource: RoundSource | undefined;
      if (p.uses) {
        const rg = col;
        col += 2;
        r.labels.forEach((label, i) => {
          ws.getCell(3 + i, rg).value = { formula: `IF(${when},${ref(3 + i, vc + 11)},"")`, result: on ? label : '' };
          ws.getCell(3 + i, rg + 1).value = { formula: `IF(${when},${ref(3 + i, vc + 12)},NA())`, result: on ? r.values[i] : { error: '#N/A' } };
        });
        roundSource = {
          labelCells: r.labels.map((_, i) => ref(3 + i, rg)),
          valueCells: [r.labels.map((_, i) => ref(3 + i, rg + 1))],
          cached: { labels: r.labels.map((l) => (on ? l : '')), values: [r.values.map((x) => (on ? x : null))] },
          formats: [r.values.map((x) => moneyFormat(x))],
        };
      }
      // The walk's Bar and Column read its own signed steps, gated the same way, each in the format its
      // size and sign need.
      let barSource: RoundSource | undefined;
      if (p.steps) {
        const steps = p.steps;
        const sg = col;
        col += 1;
        steps.forEach((x, i) => (ws.getCell(3 + i, sg).value = { formula: `IF(${when},${ref(3 + i, vc + 13)},NA())`, result: on ? x : { error: '#N/A' } }));
        barSource = {
          labelCells: p.labels.map((_, i) => ref(3 + i, gate)),
          valueCells: [steps.map((_, i) => ref(3 + i, sg))],
          cached: { labels: p.labels.map((l) => (on ? l : '')), values: [steps.map((x) => (on ? x : null))] },
          formats: [steps.map((x) => moneyFormat(x))],
        };
      }
      const labels = p.labels.map((l) => (on ? l : ''));
      const values = series.map((xs) => xs.map((x) => (on ? x : null)));
      const helpers = writeSwitchHelpers(ws, {
        sheet: MIS,
        typeCell: T,
        chosen: type,
        labelCells: p.labels.map((_, i) => ref(3 + i, gate)),
        valueCells: series.map((_, k) => p.labels.map((_, i) => ref(3 + i, gate + 1 + k))),
        cached: { labels, values },
        at: { col, row: 3 },
        // Each label keeps its own format: a margin, or the one `moneyFormat` gives its amount's size and sign.
        formats: series.map((xs) => xs.map((x) => (p.margin ? MARGIN_FMT : moneyFormat(x)))),
        roundSource,
        barSource,
      });
      col += helpers.width;
      const roundPicked = type === 'Donut' || type === 'Pie';
      const barPicked = type === 'Bar' || type === 'Column';
      const own = roundPicked && roundSource ? [r.values.map((x) => (on ? x : null))] : barPicked && barSource ? barSource.cached.values : values;
      const layers = switchCharts({
        chosen: type,
        categoriesRef: helpers.categoriesRef,
        categories: labels,
        values: switchedValues(type, own),
        series: (p.b ? [p.aLabel, 'YTD avg'] : [options[v].label]).map((name, k) => ({ name, color: p.b ? REPORT_SERIES[1 + k] : REPORT.navyMid, valuesRef: helpers.valuesRef[k] })),
        pointColors: p.labels.map((_, i) => p.colours[i] ?? seriesColour(i)),
        pointTextColors: p.labels.map((_, i) => pointText(p.bands[i])),
        roundCategories: r.labels.map((l) => (on ? l : '')),
        roundPointColors: r.labels.map((_, i) => (r.bands[i] ? BAND_COLOURS[r.bands[i] as Band] : slices[i])),
        roundPointTextColors: r.labels.map((_, i) => pointText(r.bands[i])),
        sliceValues: r.values,
        numFmt: p.margin ? MARGIN_FMT : moneyFormat(0),
        labelsFromCells: !p.margin,
        valueLabelsOnSlices: marginSlices(p),
        negativePoints: (p.steps ? [p.steps] : series).map((xs) => xs.flatMap((x, i) => (x < 0 ? [i] : []))),
        topDown: true,
      });
      for (const layer of layers)
        (layer.round ? round : flat).push({
          sheet: MIS,
          name: `${SECTION_TITLES[key]} · ${options[v].label} · ${layer.types.join(', ')}`,
          from: { col: t0 - 1, row: ROW.chart },
          to: { col: layer.round ? legendAt - 1 : t1, row: bottom },
          xml: layer.xml,
        });
    });
    if (col > base + SEC_W) throw new Error(`The ${SECTION_TITLES[key]} card needs more than ${SEC_W} hidden columns.`);
    // The slices on top, so a click on the card's left part finds them first.
    charts.push(...flat, ...round);

    // The legend of Donut and Pie, in the cells beside them (owner, 3 Dec 2026: a chart's own legend
    // would list every slot of the longest view, and the slices show only their figures). A row shows
    // while Donut or Pie is picked, and only for an item the slices draw (above zero): its share of
    // those items, its margin on a margin view, and on Monthly vs YTD's two rings both shares, the
    // month's and the YTD average's. It reads what the slices draw: the walk's uses of revenue, or the
    // view's own points.
    const rows = Math.min(n, CHART_ROWS - 4);
    const top = ROW.chart + Math.max(2, Math.floor((CHART_ROWS - rows) / 2));
    const show = `OR(${T}="Donut",${T}="Pie")`;
    const nowRound = roundOf(now);
    const sumOf = (xs: number[]) => xs.reduce((t, x) => t + Math.max(0, x), 0);
    const pct1 = (x: number) => `${(Math.round(x * 1000) / 10).toFixed(1)}%`;
    for (let i = 0; i < rows; i++) {
      const label = ref(3 + i, sw + 6);
      const value = ref(3 + i, sw + 7);
      const share = `${value}/SUMIF(${rowsOf(sw + 7)},">0")`;
      const avg = ref(3 + i, sw + 2);
      const rings = pair ? `IF(AND(${T}="Donut",${flag}=3),TEXT(${share},"0.0%")&" / "&IF(ISNUMBER(${avg}),TEXT(MAX(${avg},0)/SUMIF(${rowsOf(sw + 2)},">0"),"0.0%"),"–"),${share})` : share;
      const figure = `IF(${flag}=2,${value}/100,${rings})`;
      const x = nowRound.values[i];
      const drawn = (type === 'Donut' || type === 'Pie') && x !== undefined && x > 0;
      const cached = !drawn
        ? ''
        : marginSlices(now)
          ? x / 100
          : type === 'Donut' && now.b
            ? `${pct1(x / sumOf(nowRound.values))} / ${pct1(Math.max(now.b[i] ?? 0, 0) / sumOf(now.b))}`
            : x / sumOf(nowRound.values);
      const name = put(
        top + i,
        legendAt,
        table[5],
        { formula: `IF(AND(${show},ISNUMBER(${value})),IF(${value}>0,"● "&${label},""),"")`, result: drawn ? `● ${nowRound.labels[i]}` : '' },
        { size: 8, bold: true, color: slices[i] },
      );
      name.alignment = { vertical: 'middle', horizontal: 'left', shrinkToFit: true };
      const fig = put(top + i, t1, t1, { formula: `IF(AND(${show},ISNUMBER(${value})),IF(${value}>0,${figure},""),"")`, result: cached as never }, { size: 8, color: REPORT.muted, right: true });
      fig.numFmt = '0.00%';
      fig.alignment = { vertical: 'middle', horizontal: 'right', shrinkToFit: true };
    }
    // A banded slice's name takes its band's colour, read from the switched band beside it (sw + 9),
    // so the legend matches the slices whichever view is on screen; other views keep the palette.
    if (bandedSection && rows > 0)
      ws.addConditionalFormatting({ ref: `${colLetter(legendAt)}${top}:${colLetter(legendAt)}${top + rows - 1}`, rules: bandFontRules(`$${colLetter(sw + 9)}3`, true) });

    // How the bands were set, under the chart, for the view on screen (empty for a view without bands).
    if (ruleRow) {
      const text = all[cur].bands ? bandRuleText(all[cur].bands) : '';
      mergeKeepingBorders(ws, ruleRow, t0, t1);
      const x = ws.getCell(ruleRow, t0);
      x.value = pick(1, 7, text);
      x.font = font(7.5, REPORT.muted);
      x.alignment = { vertical: 'middle', horizontal: 'left', indent: 1, shrinkToFit: true };
    }

    // Monthly vs YTD's key, on the chart's last row: which colour (or which ring) is the month and
    // which the YTD average. Pie draws the month only, which its title says.
    if (pair) {
      const keyRow = ROW.chart + CHART_ROWS - 1;
      const isPair = kindOf(cur) === 3;
      const key = (inner: boolean) => {
        const name = inner ? pair.aLabel : 'YTD avg';
        const ring = `● ${inner ? 'Inner' : 'Outer'} ring: ${name}`;
        return {
          formula: `IF(${flag}=3,IF(${T}="Donut",${quote(ring)},IF(${T}="Pie","",${quote(`■ ${name}`)})),"")`,
          result: !isPair || type === 'Pie' ? '' : type === 'Donut' ? ring : `■ ${name}`,
        };
      };
      put(keyRow, t0, table[2], key(true), { size: 8.5, bold: true, color: REPORT_SERIES[1] });
      put(keyRow, table[3], table[5], key(false), { size: 8.5, bold: true, color: REPORT_SERIES[2] });
    }

    // The table: its title (behind an orange bar), head and rows follow the dropdown. The spacer
    // columns inside the table take the table's fill and lines and stay empty.
    const tt = ws.getCell(TABLE_TITLE, t0);
    ws.mergeCells(TABLE_TITLE, t0, TABLE_TITLE, t1);
    tt.value = pick(1, 0, all[cur].tableTitle);
    tt.font = font(11, REPORT.navy, true);
    tt.border = { left: { style: 'thick', color: { argb: argbOf(REPORT.orange) } } };
    tt.alignment = { vertical: 'middle', indent: 1 };
    const curHead = headOf(all[cur]);
    for (let c = t0; c <= t1; c++) {
      const i = table.indexOf(c);
      const x = ws.getCell(HEAD_ROW, c);
      if (i >= 0) x.value = pick(2, i, curHead[i] ?? '');
      x.font = font(8.5, 'FFFFFF', true);
      x.fill = solid(REPORT.navy);
      x.alignment = { vertical: 'middle', horizontal: i ? 'right' : 'left', indent: 1, wrapText: true };
    }
    const curLines = paddedLines(all[cur], maxRows);
    const kindCol = base + SWITCH + 5;
    for (let r = 0; r < maxRows; r++) {
      const row = HEAD_ROW + 1 + r;
      ws.getRow(row).height = 19;
      ws.getCell(row, kindCol).value = pick(3 + r, 7, curLines[r]?.kind ?? '');
      for (let c = t0; c <= t1; c++) {
        const i = table.indexOf(c);
        const x = ws.getCell(row, c);
        if (i >= 0) x.value = pick(3 + r, i, curLines[r]?.cells[i] ?? '');
        x.font = font(8.5, REPORT.ink);
        // Every cell shrinks its text to fit, so a long amount such as −₹1,94,87,709.23 is never cut off.
        x.alignment = { vertical: 'middle', horizontal: i ? 'right' : 'left', indent: i ? 0 : 1, shrinkToFit: true };
        // Light bands and light lines between the rows (option 16A); the lines between the columns
        // follow the view's head (a conditional format below), and the table's right edge is ruled.
        if (r % 2) x.fill = solid(TABLE.band);
        x.border = { bottom: thin(TABLE.grid), ...(c === t1 ? { right: thin(TABLE.grid) } : {}) };
      }
    }
    // A banded row's dot sits in the card's pad column, just before the row's name: the name cell is a
    // formula over the four views, so it cannot hold a dot of another colour. The dot shows while the
    // row has a band (sw + 8) and takes the band's colour by a conditional format.
    if (bandedSection) {
      for (let r = 0; r < maxRows; r++) {
        const band = curLines[r]?.band;
        const dot = ws.getCell(HEAD_ROW + 1 + r, pad);
        dot.value = { formula: `IF(${ref(3 + r, sw + 8)}="","","●")`, result: band ? '●' : '' };
        dot.font = font(7, band ? BAND_COLOURS[band] : REPORT.muted);
        dot.alignment = { vertical: 'middle', horizontal: 'right' };
      }
      ws.addConditionalFormatting({ ref: `${colLetter(pad)}${HEAD_ROW + 1}:${colLetter(pad)}${HEAD_ROW + maxRows}`, rules: bandFontRules(`$${colLetter(sw + 8)}3`) });
    }
    // Row styles follow the view: totals and subtotals in the reference's soft orange, the costs no
    // client or line carries in grey, negative amounts in red, the note in small grey.
    const first = HEAD_ROW + 1;
    const last = HEAD_ROW + maxRows;
    const kindRef = `$${colLetter(kindCol)}${first}`;
    // Each rule comes twice: first for a cell under a column the view on screen has (its head is not
    // empty), with a light line on its left, then without; a last rule draws only the line. So the
    // columns are divided however many the view has (option 16A), and the spacer columns, whose heads
    // stay empty, get none. LibreOffice applies only the first rule that holds, hence the pairs. A
    // rule's lines replace all four of the cell's own, so each also carries the row's line under it,
    // and in the table's last column (its own conditional format) the right edge.
    const line = { style: 'thin', color: { argb: argbOf(TABLE.grid) } } as const;
    /** The rules of a run of columns that starts at column `c` (the formulas read relative to it); `edge` rules its right side. */
    const rulesFor = (c: number, edge: boolean): ExcelJS.ConditionalFormattingRule[] => {
      const hasColumn = `LEN(${colLetter(c)}$${HEAD_ROW})>0`;
      const kindRules: Array<{ when: string; style: Partial<ExcelJS.Style> }> = [
        {
          when: `${kindRef}="total"`,
          style: {
            font: { bold: true, color: { argb: argbOf(REPORT.ink) } },
            fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: argbOf(REPORT.orangeSoft) } },
            border: { top: { style: 'thin', color: { argb: argbOf(REPORT.navy) } } },
          },
        },
        { when: `${kindRef}="subtotal"`, style: { font: { bold: true }, fill: { type: 'pattern', pattern: 'solid', bgColor: { argb: argbOf(REPORT.orangeSoft) } } } },
        { when: `${kindRef}="note"`, style: { font: { italic: true, color: { argb: argbOf(REPORT.muted) } } } },
        { when: `LEFT(${colLetter(c)}${first},1)="−"`, style: { font: { color: { argb: argbOf(REPORT.danger) } } } },
        { when: `${kindRef}="rest"`, style: { font: { color: { argb: argbOf(REPORT.muted) } } } },
      ];
      const keep = { bottom: line, ...(edge ? { right: line } : {}) };
      const rules: ExcelJS.ConditionalFormattingRule[] = [];
      const add = (formula: string, style: Partial<ExcelJS.Style>) => rules.push({ type: 'expression', priority: rules.length + 1, formulae: [formula], style });
      for (const k of kindRules) {
        add(`AND(${k.when},${hasColumn})`, { ...k.style, border: { ...k.style.border, ...keep, left: line } });
        add(k.when, k.style.border ? { ...k.style, border: { ...k.style.border, ...keep } } : k.style);
      }
      add(hasColumn, { border: { ...keep, left: line } });
      return rules;
    };
    ws.addConditionalFormatting({ ref: `${colLetter(t0)}${first}:${colLetter(t1 - 1)}${last}`, rules: rulesFor(t0, false) });
    ws.addConditionalFormatting({ ref: `${colLetter(t1)}${first}:${colLetter(t1)}${last}`, rules: rulesFor(t1, true) });
    outline(ROW.band, pad, cardEnd, end);
  });
  for (let c = DATA; c < DATA + 3 * SEC_W; c++) ws.getColumn(c).hidden = true;
  // The MIS sheet is protected with no password, so its stacked charts cannot be dragged out of line.
  // Each card's two dropdowns stay editable, the switching formulas still recalculate, and every cell
  // can still be selected. Review › Unprotect Sheet lifts it.
  await ws.protect('', { objects: false, selectLockedCells: true, selectUnlockedCells: true });

  // The CFO notes strip along the bottom: the navy heading box, then at most three notes, decisions
  // first, each under a coloured tag, as the PDF shows them.
  const decisions = s.notes.filter((n) => n.flag === 'needs_decision');
  const notes = [...decisions, ...s.notes.filter((n) => n.flag !== 'needs_decision')].slice(0, 3);
  box(NOTES, left, NOTES + 4, right, REPORT.card);
  const headCol = blocks[0].table[0];
  ws.mergeCells(TAG, headCol, TAG + 2, blocks[0].table[1]);
  const head = ws.getCell(TAG, headCol);
  head.value = 'CFO Management Notes & Action Items';
  head.font = font(12, 'FFFFFF', true);
  head.alignment = { wrapText: true, vertical: 'middle', indent: 1 };
  box(TAG, headCol, TAG + 2, blocks[0].table[1], REPORT.navy);
  const spans = splitCols(blocks[0].table[3], right - 1, 3);
  const tagColour = (flag: string, i: number) => (flag === 'needs_decision' ? REPORT.danger : [REPORT.info, REPORT.positive, REPORT.orange][i % 3]);
  if (!notes.length) put(TAG, spans[0][0], right - 1, 'No CFO notes were accepted for this month.', { color: REPORT.muted });
  notes.forEach((n, i) => {
    const [a, z] = spans[i];
    put(TAG, a, z, n.flag === 'needs_decision' ? 'Needs Decision' : n.category.charAt(0).toUpperCase() + n.category.slice(1), { bold: true, color: tagColour(n.flag, i), size: 11 });
    ws.mergeCells(TAG + 1, a, TAG + 2, z);
    const t = ws.getCell(TAG + 1, a);
    t.value = n.text;
    t.font = font(9, REPORT.ink);
    t.alignment = { wrapText: true, vertical: 'top', indent: 1 };
    if (i > 0) for (let r = TAG; r <= TAG + 2; r++) ws.getCell(r, a).border = { left: thin(REPORT.line) };
  });
  outline(NOTES, left, NOTES + 4, right);
  put(
    FOOT,
    left,
    right,
    `Prepared with VCFO Suite by SBC from the published version · ${s.periodText ?? monthLabel(s.month)} · every amount exact · pick a view in each section's Chart view box · the next sheets hold every figure's formula`,
    {
      size: 8,
      color: REPORT.muted,
    },
  );
  ws.pageSetup.printArea = `A1:${colLetter(LAST)}${FOOT}`;

  // One sheet per section with the tables of all four views as numbers, for anyone who calculates,
  // and each view's chart to the right of its table (owner, 2 Dec 2026: "visual views for all the sub
  // sections too"; 3 Dec 2026: every table one width, every chart in the same columns, option 13A).
  // The chart's figures sit in hidden columns of the same sheet, from column R.
  const sheetNames: Record<MisSectionKey, string> = { org: 'Organisation', clients: 'Clients', lines: 'Service lines' };
  for (const key of SECTION_KEYS) {
    const name = sheetNames[key];
    const sh = wb.addWorksheet(name, { views: [{ showGridLines: false }], pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 } });
    const menu = visibleViewOptions(key, s.hiddenViews) as Array<{ key: string; label: string }>;
    const order = SHEET_ORDER[key];
    const ordered = order ? [...menu].sort((a, z) => order.indexOf(a.key) - order.indexOf(z.key)) : menu;
    const models = ordered.map((o) => sectionModel(s, key, o.key, chosen[key]));
    // Every table on the sheet is as wide as its widest; the card starts after it and a narrow gap.
    const width = Math.max(2, ...models.filter((m) => !m.empty).map((m) => m.head.length));
    const card = width + 2;
    const cardEnd = card + SHEET_CARD.length - 1;
    /** The legend's name column; its figures, and the picker, sit in the card's last column. */
    const legendCol = cardEnd - 1;
    sh.columns = [
      { width: SHEET_WIDTHS.first },
      ...Array.from({ length: width - 1 }, () => ({ width: SHEET_WIDTHS.figure })),
      { width: SHEET_WIDTHS.gap },
      ...SHEET_CARD.map((w) => ({ width: w })),
    ];
    const t = sh.getCell(1, 1);
    t.value = `${s.orgName} · ${SECTION_TITLES[key]} · ${monthLong(s.month)} · INR`;
    t.font = font(14, REPORT.navy, true);
    const hint = sh.getCell(2, 1);
    hint.value = 'Click a figure to see how it is worked out and its formula. Pick a chart type in each chart’s title bar.';
    hint.font = font(9, REPORT.muted);
    let row = 4;
    // Each view's switch helpers follow the four views' figures in the hidden columns.
    let helperCol = SHEET_HELPERS;
    ordered.forEach((o, v) => {
      const m = models[v];
      const top = row;
      const h = sh.getCell(row, 1);
      h.value = o.label === m.tableTitle ? o.label : `${o.label} · ${m.tableTitle}`;
      h.font = font(11.5, REPORT.orange, true);
      h.alignment = { vertical: 'middle' };
      row++;
      if (m.empty) {
        sh.getCell(row, 1).value = m.empty;
        sh.getCell(row, 1).font = font(10, REPORT.muted);
        row += 2;
        return;
      }
      const end = writeTable(sh, row, 1, m, width);
      // The card spans the heading row and the table, and at least `SHEET_CHART_ROWS` rows; one empty row follows before the next table.
      // A banded view's card has one row more at its foot, for the line that says how the bands were set.
      const rule = m.bands ? bandRuleText(m.bands) : null;
      const span = Math.max(end - top, SHEET_CHART_ROWS) + (rule ? 1 : 0);
      /** The card's last row the chart and the legend may take: the rule line, when there is one, has the row under it. */
      const chartEnd = top + span - 1 - (rule ? 1 : 0);
      // The picker opens in the type the export was asked for (owner, 3 Dec 2026). A donut's own
      // figures leave out what is not above zero, so its chart plots the same view's bar figures,
      // which keep every item.
      const type = switchTypeOf(m);
      // The profit walk draws as the app does: a line (and area) of the running figure, and bars (and
      // columns) of each step's own signed amount, whichever type the export was asked for.
      const walk = key === 'org' && o.key === 'contribution';
      const src = walk ? sectionModel(s, key, o.key, 'line') : m.chart.kind === 'donut' ? sectionModel(s, key, o.key, 'bar') : banded(s, key, o.key, m);
      const steps = walk && src.chart.kind === 'line' ? src.chart.steps : null;
      const bars = steps ? steps.map((st) => ({ label: st.label, value: st.value })) : null;
      // The cell legend sits in the card's last two columns, beside the narrower Donut and Pie.
      const legend = { col: legendCol, firstRow: top + 1, lastRow: chartEnd };
      // The profit walk's running figures make no sense as slices: its Donut and Pie show how revenue
      // and other income were used instead (a loss leaves PAT out, and the title says so).
      const pnl = orgPnl(s.statement);
      const slices = walk
        ? [
            { label: 'Direct costs', value: pnl.direct, tone: 3 },
            { label: 'Overheads', value: pnl.overheads, tone: 1 },
            { label: 'Depreciation + Interest', value: pnl.depInt, tone: 2 },
            { label: 'Tax', value: pnl.tax, tone: 4 },
            { label: 'PAT', value: pnl.pat, tone: 0 },
          ]
        : key === 'org'
          ? null
          : (() => {
              // The Client and Service line views: Donut and Pie draw the view's own donut (owner, 10 Dec 2026).
              const ring = sectionModel(s, key, o.key, 'donut').chart;
              return ring.kind === 'donut' && ring.items.length ? ring.items.map((i, n) => ({ label: i.label, value: i.value, tone: n, ...(i.band ? { band: i.band } : {}) })) : null;
            })();
      const slicesTitle = walk ? undefined : `${m.viewLabel} · donut`;
      const chart = sectionSheetChart(sh, name, m, src, SHEET_DATA + v * 3, { typeCell: absRef(top, cardEnd), chosen: type, helperCol, legend, slices, slicesTitle, bars });
      if (chart) {
        helperCol += chart.width;
        // The card: its title bar on the heading row, with the chart's title (which says what the
        // picked type leaves out, so it is a formula over the picker) and the picker; a thin outline
        // round the bar and the chart.
        const title = chartTitleOf(m);
        outlineCells(sh, top, card, top + span - 1, cardEnd);
        cardBar(sh, {
          row: top,
          c1: card,
          c2: cardEnd,
          titleEnd: legendCol - 1,
          pickCol: cardEnd,
          title: { formula: `"${title.replace(/"/g, '""')}"&${chart.suffix.formula}`, result: title + chart.suffix.text },
          type,
        });
        sh.getRow(top).height = 22;
        // Every layer starts on the row under the title bar, the table's head row. Donut and Pie (and
        // every layer of Monthly vs YTD) stop before the legend's two columns; the others take the
        // card's full width. The slices go on top, as on the MIS sheet.
        const narrow = (layer: SwitchLayer) => layer.round || chart.legendAlways;
        for (const layer of [...chart.layers.filter((l) => !l.round), ...chart.layers.filter((l) => l.round)])
          charts.push({
            sheet: name,
            name: `${name} · ${o.label} · ${layer.types.join(', ')}`,
            from: { col: card - 1, row: top },
            to: { col: narrow(layer) ? legendCol - 1 : cardEnd, row: chartEnd },
            xml: layer.xml,
          });
        // Under the chart, inside the card, how this month's bands were set (owner, 10 Dec 2026). Each
        // view has its own card here, so the line is fixed text: three dots in the band colours, then the rule.
        if (rule) bandRuleCell(sh, chartEnd + 1, card, cardEnd, rule);
      }
      row = top + span + 1;
    });
    for (let c = SHEET_DATA; c < helperCol; c++) sh.getColumn(c).hidden = true;
  }

  // Late entries for last month (owner, 7 Dec 2026): changes made after its close, on their own sheet.
  const late = s.lateEntries?.items.length ? s.lateEntries : null;
  if (late) {
    const le = wb.addWorksheet('Late entries', { views: [{ showGridLines: false }] });
    le.getCell(1, 1).value = lateEntriesTitle(late.month);
    le.getCell(1, 1).font = font(14, REPORT.navy, true);
    le.getCell(2, 1).value = lateEntriesNote(late);
    le.getCell(2, 1).font = font(9, REPORT.muted);
    le.addRow([]);
    le.addRow(['Item', 'Head', 'In the closed report', 'Now', 'Change']).eachCell((c) => {
      c.font = font(10, 'FFFFFF', true);
      c.fill = solid(REPORT.navy);
    });
    const money = '#,##0.00;[Red]-#,##0.00';
    for (const i of late.items) {
      const row = le.addRow([i.label, i.group, i.before, i.after, i.change]);
      row.eachCell((c, n) => {
        c.font = font(10, REPORT.ink);
        if (n >= 3) c.numFmt = money;
      });
    }
    for (const [label, value] of [['Net effect on EBITDA', late.ebitda], ['Net effect on PAT', late.pat]] as const) {
      const row = le.addRow([label, '', '', '', value]);
      row.eachCell((c, n) => {
        c.font = font(10, REPORT.navy, true);
        c.border = { top: { style: 'thin', color: { argb: argbOf(REPORT.navy) } } };
        if (n === 5) c.numFmt = money;
      });
    }
    le.columns.forEach((c, i) => (c.width = i === 0 ? 34 : i === 1 ? 18 : 20));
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
