import ExcelJS from 'exceljs';
import { toTableRows } from '../rows';
import type { DocCells, DocColumn } from '../types';
import { addDataRow, addHeaderRow, addTitleBlock, addTotalRow, applyPrintSetup, autoWidth, paiseColumns, type TitleBlock } from './sheet';

export type ListSheet = {
  /** The tab name; characters Excel forbids are replaced and it is cut to 31. */
  name: string;
  columns: readonly DocColumn[];
  rows: readonly DocCells[];
  /** The total row; "Total" is added to the first column when it is empty. */
  totals?: DocCells;
};

export type ListWorkbookInput = Omit<TitleBlock, 'logo'> & {
  sheets: readonly ListSheet[];
  logo?: TitleBlock['logo'];
  orientation?: 'landscape' | 'portrait';
};

/** An Excel tab name: no `[]:*?/\`, at most 31 characters, never empty, never repeated. */
function sheetName(name: string, taken: ReadonlySet<string>): string {
  const base = (name.replace(/[[\]:*?/\\]/g, ' ').trim() || 'Sheet').slice(0, 31);
  let candidate = base;
  for (let n = 2; taken.has(candidate.toLowerCase()); n++) candidate = `${base.slice(0, 31 - String(n).length - 1)} ${n}`;
  return candidate;
}

/** Add one list as a finished sheet: title block, orange head, zebra rows, total, widths, print setup. */
export function addListSheet(wb: ExcelJS.Workbook, sheet: ListSheet, title: TitleBlock): ExcelJS.Worksheet {
  const taken = new Set(wb.worksheets.map((w) => w.name.toLowerCase()));
  const ws = wb.addWorksheet(sheetName(sheet.name, taken), { views: [{ showGridLines: false }] });
  const head = addTitleBlock(ws, title);
  addHeaderRow(ws, head, sheet.columns);
  const paise = paiseColumns(sheet.columns, [...sheet.rows, ...(sheet.totals ? [sheet.totals] : [])]);
  let r = head + 1;
  let n = 0;
  for (const row of toTableRows(sheet.columns, { rows: sheet.rows, totals: sheet.totals })) {
    if (row.type === 'total') addTotalRow(ws, r, sheet.columns, row.cells, paise);
    else if (row.type !== 'group') addDataRow(ws, r, sheet.columns, row.cells, { zebra: n++ % 2 === 1, paise });
    r++;
  }
  autoWidth(ws, sheet.columns, { fromRow: head });
  return ws;
}

/**
 * Any list as a branded workbook, one sheet per entry in `sheets`. Returns the .xlsx bytes.
 * Money columns show ₹ with lakh grouping and red negatives; dates are dd-mmm-yyyy; status cells
 * are coloured by the shared status map; every sheet is A4, one page wide, with the standard footer.
 */
export async function buildListWorkbook(input: ListWorkbookInput): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'VCFO Suite';
  wb.created = new Date();
  const { sheets, orientation, ...title } = input;
  for (const sheet of sheets) {
    const ws = addListSheet(wb, sheet, title);
    applyPrintSetup(ws, { orientation, headerRow: 5 });
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}
