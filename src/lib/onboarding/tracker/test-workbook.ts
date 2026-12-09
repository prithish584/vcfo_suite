import ExcelJS from 'exceljs';

/**
 * Builds synthetic tracker workbooks for the tracker tests. Only tests import this file. The
 * workbooks copy the layout of SBC's monthly tracker template (title rows, a header row, one row
 * per filing, a labour registers block, a signature block), never any client's data.
 */

export type CellInput = string | number | Date | ExcelJS.CellErrorValue | null;

export interface SheetSpec {
  name: string;
  state?: 'visible' | 'hidden';
  /** "new": S.No | Act/Compliance | Forms | Due Date | Filed Date | Remarks. "old": the 2024 header. */
  header?: 'new' | 'old';
  title?: string;
  /** Blank rows above the title, as some sheets have. */
  topPadding?: number;
  /** The first column of the table (the real template starts at B or C). */
  firstColumn?: number;
  /** [S.No, Act, Form, Due, Filed, Remarks] */
  rows: CellInput[][];
  /** Merges in table coordinates: rows are 0-based data rows, columns 0 (S.No) to 5 (Remarks). */
  merges?: { fromRow: number; toRow: number; column: number }[];
  /** 0-based data rows to hide. */
  hiddenRows?: number[];
  signature?: boolean;
}

export const NEW_HEADER = ['S.No', 'Act/Compliance', 'Forms', 'Due Date', 'Filed Date', 'Remarks'];
export const OLD_HEADER = ['S.No', 'Compliance', 'Forms', 'Due Date', 'Date of Filing/Preparation', 'Status'];

/** A UTC date, as Excel date cells read back. */
export const d = (iso: string) => new Date(`${iso}T00:00:00Z`);

/** The Excel row number of data row `i` in a sheet built from `spec`. */
export function excelRow(spec: SheetSpec, i: number): number {
  return headerRowOf(spec) + 1 + i;
}

function headerRowOf(spec: SheetSpec): number {
  return (spec.topPadding ?? 1) + (spec.title ? 2 : 0) + 1;
}

export async function buildTrackerWorkbook(sheets: SheetSpec[]): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  for (const spec of sheets) {
    const ws = workbook.addWorksheet(spec.name, { state: spec.state ?? 'visible' });
    const first = spec.firstColumn ?? 2;
    let r = (spec.topPadding ?? 1) + 1;
    if (spec.title) {
      ws.getCell(r, first).value = 'Acme Software Private Limited';
      ws.getCell(r + 1, first).value = spec.title;
      r += 2;
    }
    const header = spec.header === 'old' ? OLD_HEADER : NEW_HEADER;
    header.forEach((h, i) => (ws.getCell(r, first + i).value = h));
    const top = r + 1;
    spec.rows.forEach((row, i) => {
      row.forEach((value, c) => {
        if (value !== null && value !== undefined) ws.getCell(top + i, first + c).value = value as ExcelJS.CellValue;
      });
    });
    for (const m of spec.merges ?? []) ws.mergeCells(top + m.fromRow, first + m.column, top + m.toRow, first + m.column);
    for (const i of spec.hiddenRows ?? []) ws.getRow(top + i).hidden = true;
    if (spec.signature) {
      const s = top + spec.rows.length + 2;
      ws.getCell(s, first + 1).value = '___________________';
      ws.getCell(s, first + 4).value = '___________________';
      ws.getCell(s + 1, first + 1).value = 'Reporting Manager';
      ws.getCell(s + 1, first + 4).value = 'Reporting Partner';
      ws.getCell(s + 2, first + 1).value = 'Date:';
      ws.getCell(s + 2, first + 4).value = 'Date:';
    }
  }
  return Buffer.from(await workbook.xlsx.writeBuffer());
}
