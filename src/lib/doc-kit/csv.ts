/**
 * SBC Document Kit — CSV. UTF-8 with a byte-order mark (so Excel opens ₹ and names right), CRLF line
 * ends, and every cell quoted when it holds a comma, quote or line break. Text that would run as an
 * Excel formula (starts with = + - @) gets a leading apostrophe, except plain numbers and a lone dash.
 * Files a person edits and imports again pass `{ formulaGuard: false }`; the readers call
 * `unguardCsvCell` so older guarded files still read back as written.
 */

export type CsvCell = string | number | boolean | Date | null | undefined;

export const CSV_BOM = '﻿';
export const CSV_MIME = 'text/csv;charset=utf-8';

const NUMERIC = /^[+-]?\d[\d,]*(\.\d+)?$/;
const FORMULA_START = /^[=+\-@\t\r]/;
const DASH_PLACEHOLDER = /^[-–—]$/;
const GUARDED = /^'(?=[=+\-@])/;

export interface CsvOptions {
  /** Prefix text that would run as an Excel formula with an apostrophe. Default true. */
  formulaGuard?: boolean;
}

/** Undoes the guard apostrophe `toCsv` adds: one leading ' before = + - @ is removed. */
export function unguardCsvCell(s: string): string {
  return s.replace(GUARDED, '');
}

function cellText(v: CsvCell, guard: boolean): string {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  const s = String(v);
  return guard && typeof v === 'string' && FORMULA_START.test(s) && !NUMERIC.test(s) && !DASH_PLACEHOLDER.test(s) ? `'${s}` : s;
}

function quote(v: CsvCell, guard: boolean): string {
  const s = cellText(v, guard);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** The CSV text: BOM, the head row, then the rows, each ended with CRLF. */
export function toCsv(head: readonly string[], rows: ReadonlyArray<ReadonlyArray<CsvCell>>, options: CsvOptions = {}): string {
  const guard = options.formulaGuard ?? true;
  const lines = [head, ...rows].map((r) => r.map((v) => quote(v, guard)).join(','));
  return `${CSV_BOM}${lines.join('\r\n')}\r\n`;
}
