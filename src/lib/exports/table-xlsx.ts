import ExcelJS from 'exceljs';
import { preparedOnIST, type ColumnKind, type DocCells, type DocColumn } from '@/lib/doc-kit';
import { addDataRow, addHeaderRow, addListSheet, applyPrintSetup, autoWidth, FIRST_TABLE_ROW, paiseColumns } from '@/lib/doc-kit/xlsx';

export type TableCell = string | number | null;

export interface ExportTable {
  /** The sheet name (Excel allows 31 characters). */
  sheet: string;
  columns: string[];
  rows: TableCell[][];
  /** The kind of each column, by position. A column left out (or a table with none) is worked out from its heading and values. */
  kinds?: ColumnKind[];
}

export type TablesWorkbookOptions = {
  /** The title block's heading. Default: the sheet name. */
  title?: string;
  /** The client or scope the list is about, shown under the title. */
  client?: string | null;
  /** `false`: no title block, the head row is row 1 (for sheets a person or program reads back by row). Default `true`. */
  titleBlock?: boolean;
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const STATUS_HEADING = /^(status|health|result)$/i;
const DATE_HEADING = /(^|\s)(date|due|due date|next due|last filed|expires?|expiry)$/i;
const MONEY_HEADING = /(amount|₹|\brs\b|fee|fees|balance|total)$/i;

const present = (rows: readonly TableCell[][], i: number): TableCell[] => rows.map((r) => r[i] ?? null).filter((v) => v !== null && v !== '');

/** The kind of one column: its explicit kind, else guessed from the heading and the values (a guess must hold for every value). */
export function columnKind(heading: string, values: readonly TableCell[], explicit?: ColumnKind): ColumnKind {
  if (explicit) return explicit;
  const label = heading.trim();
  if (STATUS_HEADING.test(label)) return 'status';
  if (values.length === 0) return 'text';
  if (DATE_HEADING.test(label) && values.every((v) => typeof v === 'string' && ISO_DATE.test(v))) return 'date';
  if (values.every((v) => typeof v === 'number')) return MONEY_HEADING.test(label) ? 'money' : 'number';
  return 'text';
}

/** The table as kit columns and rows. Keys are positions, so two columns with the same heading stay apart. */
export function toListSheet(table: ExportTable): { columns: DocColumn[]; rows: DocCells[] } {
  const columns = table.columns.map((label, i): DocColumn => ({ key: `c${i}`, label, kind: columnKind(label, present(table.rows, i), table.kinds?.[i]) }));
  const rows = table.rows.map((r) => Object.fromEntries(columns.map((c, i) => [c.key, r[i] ?? null])));
  return { columns, rows };
}

/** An Excel tab name's limits are enforced by the kit; "Sheet" stands in for an empty name. */
const sheetLabel = (name: string) => name.trim() || 'Sheet';

/** A sheet with the head row at row 1: the kit's head, rows and widths, without the title block. */
function addPlainSheet(wb: ExcelJS.Workbook, name: string, table: ExportTable): ExcelJS.Worksheet {
  const { columns, rows } = toListSheet(table);
  const ws = wb.addWorksheet(name, { views: [{ showGridLines: false }] });
  addHeaderRow(ws, 1, columns);
  const paise = paiseColumns(columns, rows);
  rows.forEach((cells, i) => addDataRow(ws, i + 2, columns, cells, { zebra: i % 2 === 1, paise }));
  autoWidth(ws, columns);
  return ws;
}

/** A tab name Excel accepts (no `[]:*?/\\`, at most 31 characters) that is not used yet. */
function uniqueName(name: string, taken: Set<string>): string {
  const base = name.replace(/[[\]:*?/\\]/g, ' ').trim().slice(0, 31) || 'Sheet';
  let candidate = base;
  for (let n = 2; taken.has(candidate.toLowerCase()); n += 1) candidate = `${base.slice(0, 28)} ${n}`;
  taken.add(candidate.toLowerCase());
  return candidate;
}

/**
 * GL-06: one or more tables as an .xlsx on the SBC document kit: a title block (list name, client,
 * "Prepared on"), an orange frozen head with filter, zebra rows, ₹ / dd-mmm-yyyy / status cells by
 * column kind, and an A4 one-page-wide print setup. Shared by the list exports and the project
 * ZIP's spreadsheets.
 */
export async function tablesWorkbook(tables: ExportTable[], options: TablesWorkbookOptions = {}): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'VCFO Suite';
  wb.created = new Date();
  const preparedOn = preparedOnIST();
  const names = new Set<string>();
  for (const table of tables) {
    if (options.titleBlock === false) {
      const name = uniqueName(sheetLabel(table.sheet), names);
      applyPrintSetup(addPlainSheet(wb, name, table), { headerRow: 1 });
      continue;
    }
    const { columns, rows } = toListSheet(table);
    const title = { title: options.title ?? sheetLabel(table.sheet), client: options.client ?? undefined, preparedOn };
    const ws = addListSheet(wb, { name: sheetLabel(table.sheet), columns, rows }, title);
    applyPrintSetup(ws, { headerRow: FIRST_TABLE_ROW });
  }
  return new Uint8Array(await wb.xlsx.writeBuffer());
}
