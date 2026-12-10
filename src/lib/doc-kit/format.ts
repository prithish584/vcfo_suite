import { exact, pct as ratioPct } from '@/lib/mis/format';
import { todayIST } from '@/lib/compliance/filings';
import type { CellValue, ColumnKind } from './types';

/**
 * SBC Document Kit — how a value is written in a document. One set of rules for the PDF, the Excel
 * labels and the CSV: ₹ with Indian grouping, a true minus sign, paise only when there are any.
 */

const MINUS = '−';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const PLAIN = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2, minimumFractionDigits: 0 });
export const DASH = '–';

const isNumber = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

/** ₹45,26,384 or ₹45,26,384.37; a negative carries a true minus; empty gives a dash. */
export const money = exact;

/** A plain number with Indian grouping: 45,26,384 or 1,250.5. A negative carries a true minus. */
export function number(n: number | null | undefined): string {
  if (!isNumber(n)) return DASH;
  const a = Math.round(Math.abs(n) * 100) / 100;
  return `${n < 0 && a > 0 ? MINUS : ''}${PLAIN.format(a)}`;
}

/** A ratio as a percentage: 0.1234 gives 12.3%. A negative carries a true minus. */
export function pct(n: number | null | undefined, digits = 1): string {
  return ratioPct(n, digits).replace(/^-/, MINUS);
}

/** A date as dd-MMM-yyyy (05-Nov-2026). An ISO date string is read as written, with no time-zone shift. */
export function date(d: Date | string | null | undefined): string {
  if (d === null || d === undefined || d === '') return DASH;
  const iso = typeof d === 'string' ? /^(\d{4})-(\d{2})-(\d{2})/.exec(d) : null;
  if (iso) return `${iso[3]}-${MONTHS[Number(iso[2]) - 1] ?? '???'}-${iso[1]}`;
  const dt = typeof d === 'string' ? new Date(d) : d;
  if (Number.isNaN(dt.getTime())) return DASH;
  return `${String(dt.getDate()).padStart(2, '0')}-${MONTHS[dt.getMonth()]}-${dt.getFullYear()}`;
}

/** Today's India date as dd-MMM-yyyy, for "Prepared on" lines. Never the server's own time zone. */
export const preparedOnIST = (now: Date = new Date()): string => date(todayIST(now));

/** A cell value as text for its column kind. Text and status values pass through. */
export function formatCell(value: CellValue, kind: ColumnKind = 'text'): string {
  if (value === null || value === undefined || value === '') return kind === 'text' || kind === 'status' ? '' : DASH;
  if (kind === 'date') return typeof value === 'string' && !/^\d{4}-\d{2}-\d{2}/.test(value) ? value : date(value as Date | string);
  if (typeof value === 'number') {
    if (kind === 'money') return money(value);
    if (kind === 'pct') return pct(value);
    if (kind === 'number') return number(value);
  }
  return value instanceof Date ? date(value) : String(value);
}

/** True when the value is a negative number (shown in red). */
export const isNegative = (value: CellValue): boolean => isNumber(value) && Math.round(value * 100) < 0;
