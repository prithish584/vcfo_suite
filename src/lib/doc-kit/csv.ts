/**
 * SBC Document Kit — CSV. UTF-8 with a byte-order mark (so Excel opens ₹ and names right), CRLF line
 * ends, and every cell quoted when it holds a comma, quote or line break. Text that would run as an
 * Excel formula (starts with = + - @) gets a leading apostrophe, except plain numbers.
 */

export type CsvCell = string | number | boolean | Date | null | undefined;

export const CSV_BOM = '﻿';
export const CSV_MIME = 'text/csv;charset=utf-8';

const NUMERIC = /^[+-]?\d[\d,]*(\.\d+)?$/;
const FORMULA_START = /^[=+\-@\t\r]/;

function cellText(v: CsvCell): string {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  const s = String(v);
  return typeof v === 'string' && FORMULA_START.test(s) && !NUMERIC.test(s) ? `'${s}` : s;
}

function quote(v: CsvCell): string {
  const s = cellText(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** The CSV text: BOM, the head row, then the rows, each ended with CRLF. */
export function toCsv(head: readonly string[], rows: ReadonlyArray<ReadonlyArray<CsvCell>>): string {
  const lines = [head, ...rows].map((r) => r.map(quote).join(','));
  return `${CSV_BOM}${lines.join('\r\n')}\r\n`;
}
