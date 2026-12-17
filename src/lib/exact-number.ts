/**
 * EXACT NUMBERS — long codes kept as the digits that were written.
 *
 * A JavaScript number holds whole numbers exactly only up to 9,007,199,254,740,991 (16 digits).
 * An ESIC employer code has 17 digits, and some PF, bank and registration numbers are as long, so
 * reading one as a number quietly changes its last digits ("52000123450001001" becomes
 * 52000123450001000). These helpers keep such codes as text, and refuse a number that has already
 * lost digits rather than save it as if it were right.
 */

/** True for a number too large to hold every digit exactly, such as a 17-digit code read as a number. */
export function isInexactNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && Math.abs(value) > Number.MAX_SAFE_INTEGER;
}

/**
 * A number as the text a person would have typed, or null when it is too large to be exact. The
 * caller then leaves the value for a person instead of saving rounded digits.
 */
export function exactNumberText(value: number): string | null {
  if (!Number.isFinite(value) || isInexactNumber(value)) return null;
  return String(value);
}

type JsonReviverContext = { source?: string };

/**
 * `JSON.parse`, except that a number too large to be exact comes back as the digits written in the
 * JSON text ("52000123450001001"), not as a rounded number. Smaller numbers stay numbers.
 * Needs Node 21 or later, where a reviver is handed the source text; on an older runtime the
 * number comes back rounded and `exactNumberText` refuses it.
 */
export function parseJsonExact(text: string): unknown {
  const reviver = (_key: string, value: unknown, context?: JsonReviverContext) =>
    isInexactNumber(value) && typeof context?.source === 'string' && /^-?\d+$/.test(context.source) ? context.source : value;
  return JSON.parse(text, reviver as (key: string, value: unknown) => unknown);
}
