import type ExcelJS from 'exceljs';
import { logoPng } from '../assets';
import { isNegative } from '../format';
import { alignOf } from '../rows';
import { statusTone, toneColor, toneSoft } from '../status';
import { COLOR, PREPARED_WITH } from '../tokens';
import type { CellValue, DocCells, DocColumn } from '../types';
import { argb, DATE_FORMAT, moneyFormat, NUMBER_FORMAT, NUMBER_FORMAT_2, PCT_FORMAT, XLSX_FONT } from './formats';

/**
 * SBC Document Kit — exceljs helpers. Build a sheet in this order: `addTitleBlock`, `addHeaderRow`,
 * `addDataRow` (once per row), `addTotalRow`, `autoWidth`, `applyPrintSetup`. `buildListWorkbook`
 * (list.ts) does all of it for a plain list.
 */

const solid = (hex: string): ExcelJS.Fill => ({ type: 'pattern', pattern: 'solid', fgColor: { argb: argb(hex) } });
const font = (size: number, hex: string, bold = false): Partial<ExcelJS.Font> => ({ name: XLSX_FONT, size, bold, color: { argb: argb(hex) } });
const hair = { style: 'thin', color: { argb: argb(COLOR.line) } } as const;

export type TitleBlock = {
  title: string;
  client?: string;
  period?: string;
  /** Shown as "Prepared on …". */
  preparedOn?: string;
  /** PNG bytes. Default: the SBC logo. `false` leaves the logo out. */
  logo?: Buffer | false;
};

/** The row of the first free line under the title block (a blank row separates it from the table). */
export const FIRST_TABLE_ROW = 5;

/** Rows 1 to 3: the logo, the title in navy 16pt bold, then client, period and prepared-on in muted text. Returns the row for the table head. */
export function addTitleBlock(ws: ExcelJS.Worksheet, t: TitleBlock): number {
  ws.getRow(1).height = 32;
  ws.getRow(2).height = 24;
  ws.getRow(3).height = 16;
  const logo = t.logo === false ? null : (t.logo ?? logoPng('sbc'));
  if (logo) {
    const id = ws.workbook.addImage({ buffer: logo as unknown as ExcelJS.Buffer, extension: 'png' });
    ws.addImage(id, { tl: { col: 0.05, row: 0.1 }, ext: { width: 108, height: 32 } });
  }
  const title = ws.getCell(2, 1);
  title.value = t.title;
  title.font = font(16, COLOR.navy, true);
  title.alignment = { vertical: 'middle' };
  const line = [t.client, t.period, t.preparedOn ? `Prepared on ${t.preparedOn}` : null].filter(Boolean).join('   ·   ');
  const meta = ws.getCell(3, 1);
  meta.value = line;
  meta.font = font(10, COLOR.muted);
  meta.alignment = { vertical: 'middle' };
  return FIRST_TABLE_ROW;
}

/** The orange head row (white bold), with an autofilter, and the sheet frozen below it. */
export function addHeaderRow(ws: ExcelJS.Worksheet, rowNumber: number, columns: readonly DocColumn[]): ExcelJS.Row {
  const row = ws.getRow(rowNumber);
  row.height = 22;
  columns.forEach((c, i) => {
    const cell = row.getCell(i + 1);
    cell.value = c.label;
    cell.font = font(10, COLOR.white, true);
    cell.fill = solid(COLOR.orange);
    cell.alignment = { vertical: 'middle', horizontal: alignOf(c), wrapText: true, indent: 1 };
  });
  ws.autoFilter = { from: { row: rowNumber, column: 1 }, to: { row: rowNumber, column: columns.length } };
  ws.views = [{ state: 'frozen', ySplit: rowNumber, showGridLines: false }];
  return row;
}

/** A date cell value: a `Date` as is, an ISO `YYYY-MM-DD` string as that day at 00:00 UTC (no time-zone shift). */
function dateValue(v: CellValue): Date | null {
  if (v instanceof Date) return v;
  if (typeof v !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(v);
  return m ? new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))) : null;
}

/** Colour a status cell from the shared status map: coloured bold text on a soft background. */
export function styleStatusCell(cell: ExcelJS.Cell, status: string): void {
  const tone = statusTone(status);
  cell.font = font(10, toneColor(tone), true);
  cell.fill = solid(toneSoft(tone));
}

/** Which money columns need paise: those with any value that is not a whole rupee. */
export function paiseColumns(columns: readonly DocColumn[], rows: readonly DocCells[]): Set<string> {
  const keys = columns.filter((c) => c.kind === 'money').map((c) => c.key);
  return new Set(keys.filter((k) => rows.some((r) => typeof r[k] === 'number' && Math.round((r[k] as number) * 100) % 100 !== 0)));
}

type RowStyle = { zebra?: boolean; bold?: boolean; paise?: ReadonlySet<string> };

function writeCell(cell: ExcelJS.Cell, c: DocColumn, v: CellValue, o: RowStyle): void {
  const kind = c.kind ?? 'text';
  cell.alignment = { vertical: 'middle', horizontal: alignOf(c), wrapText: kind === 'text', indent: 1 };
  cell.font = font(10, COLOR.ink, o.bold);
  if (v === null || v === undefined || v === '') return;
  if (kind === 'money' && typeof v === 'number') {
    cell.value = v;
    cell.numFmt = moneyFormat(v, o.paise?.has(c.key));
  } else if (kind === 'number' && typeof v === 'number') {
    cell.value = v;
    cell.numFmt = Number.isInteger(v) ? NUMBER_FORMAT : NUMBER_FORMAT_2;
  } else if (kind === 'pct' && typeof v === 'number') {
    cell.value = v;
    cell.numFmt = PCT_FORMAT;
  } else if (kind === 'date') {
    const d = dateValue(v);
    cell.value = d ?? String(v);
    if (d) cell.numFmt = DATE_FORMAT;
  } else {
    cell.value = v instanceof Date ? v : String(v);
  }
  if (kind === 'status') styleStatusCell(cell, String(v));
  else if (isNegative(v)) cell.font = font(10, COLOR.danger, o.bold);
}

/** One data row: typed values, number formats, optional zebra shading and a hairline under it. */
export function addDataRow(ws: ExcelJS.Worksheet, rowNumber: number, columns: readonly DocColumn[], cells: DocCells, o: RowStyle = {}): ExcelJS.Row {
  const row = ws.getRow(rowNumber);
  columns.forEach((c, i) => {
    const cell = row.getCell(i + 1);
    writeCell(cell, c, cells[c.key], o);
    if (o.zebra && c.kind !== 'status') cell.fill = solid(COLOR.rowAlt);
    cell.border = { bottom: hair };
  });
  return row;
}

/** The total row: bold, white, with a medium navy rule on top. Put the label ("Total") in the first column's cell. */
export function addTotalRow(ws: ExcelJS.Worksheet, rowNumber: number, columns: readonly DocColumn[], cells: DocCells, paise?: ReadonlySet<string>): ExcelJS.Row {
  const row = addDataRow(ws, rowNumber, columns, cells, { bold: true, paise });
  row.height = 20;
  row.eachCell({ includeEmpty: true }, (cell, n) => {
    if (n > columns.length) return;
    cell.border = { top: { style: 'medium', color: { argb: argb(COLOR.navy) } }, bottom: hair };
  });
  return row;
}

/** Column widths from the longest text in each column, between `min` and `max` characters. (`DocColumn.width` is the PDF's relative share and is not used here.) */
export function autoWidth(ws: ExcelJS.Worksheet, columns: readonly DocColumn[], o: { min?: number; max?: number; fromRow?: number } = {}): void {
  const { min = 9, max = 60, fromRow = 1 } = o;
  columns.forEach((c, i) => {
    let widest = c.label.length + 3;
    ws.getColumn(i + 1).eachCell({ includeEmpty: false }, (cell, rowNumber) => {
      if (rowNumber < fromRow || cell.value instanceof Date) return;
      const text = cell.value === null || cell.value === undefined ? '' : String(typeof cell.value === 'object' && 'result' in cell.value ? cell.value.result : cell.value);
      widest = Math.max(widest, (typeof cell.value === 'number' ? text.length + 6 : text.length) + 2);
    });
    ws.getColumn(i + 1).width = Math.min(max, Math.max(min, c.kind === 'date' ? 13 : widest));
  });
}

/** A4 landscape, one page wide, margins as the MIS workbook, the head row repeated, and the footer "Prepared with…" and "Page X of Y". */
export function applyPrintSetup(ws: ExcelJS.Worksheet, o: { orientation?: 'landscape' | 'portrait'; headerRow?: number } = {}): void {
  ws.pageSetup = {
    orientation: o.orientation ?? 'landscape',
    paperSize: 9,
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    margins: { left: 0.25, right: 0.25, top: 0.3, bottom: 0.3, header: 0.15, footer: 0.15 },
    ...(o.headerRow ? { printTitlesRow: `${o.headerRow}:${o.headerRow}` } : {}),
  };
  ws.headerFooter = { oddFooter: `&L&8${PREPARED_WITH}&R&8Page &P of &N` };
}
