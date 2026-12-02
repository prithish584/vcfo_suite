/**
 * MIS — number and month formatting for the page, the email and the Excel pack (Indian grouping, lakhs and crores, YYYY-MM).
 */

const INR = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
const INR2 = new Intl.NumberFormat('en-IN', {
  maximumFractionDigits: 2,
  minimumFractionDigits: 0,
});

/** ₹ with Indian grouping: 5,24,16,884. */
export function rupees(n: number | null | undefined, decimals = false): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '–';
  return `₹${(decimals ? INR2 : INR).format(n)}`;
}

const EXACT = new Intl.NumberFormat('en-IN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/**
 * The exact amount (owner, 1 Dec 2026: "show the exact number everywhere"): ₹ with Indian grouping
 * and the paise when there are any, ₹45,26,384 or ₹45,26,384.37. Never rounded to lakhs or crores.
 * A negative amount carries a true minus sign.
 */
export function exact(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '–';
  const a = Math.round(Math.abs(n) * 100) / 100;
  const sign = n < 0 && a > 0 ? '−' : '';
  return `${sign}₹${Number.isInteger(a) ? INR.format(a) : EXACT.format(a)}`;
}

const USD = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const USD2 = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/**
 * The exact amount in the currency the viewer chose (owner, 2 Dec 2026: INR by default, or US
 * dollars): ₹ with Indian grouping (`exact`), or $ with western grouping, $1,234,567.89.
 */
export function exactIn(n: number | null | undefined, currency: string | null | undefined): string {
  if (currency !== 'USD') return exact(n);
  if (n === null || n === undefined || !Number.isFinite(n)) return '–';
  const a = Math.round(Math.abs(n) * 100) / 100;
  const sign = n < 0 && a > 0 ? '−' : '';
  return `${sign}$${Number.isInteger(a) ? USD.format(a) : USD2.format(a)}`;
}

/** The change from one exact amount to another, signed: +₹22,334 or −₹3,728. */
export function exactChange(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '–';
  const s = exact(n);
  return Math.round(n * 100) === 0 ? s : n > 0 ? `+${s}` : s;
}

/** Short form (₹5.24 Cr, ₹97.7 L, ₹8,500). MIS shows exact amounts everywhere since 1 Dec 2026; kept for other callers. */
export function short(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '–';
  const a = Math.abs(n);
  const sign = n < 0 ? '−' : '';
  if (a >= 1e7) return `${sign}₹${(a / 1e7).toFixed(2)} Cr`;
  if (a >= 1e5) return `${sign}₹${(a / 1e5).toFixed(1)} L`;
  return `${sign}₹${INR.format(a)}`;
}

export function pct(n: number | null | undefined, digits = 1): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '–';
  return `${(n * 100).toFixed(digits)}%`;
}

export function hours(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '–';
  return `${INR2.format(n)} h`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-04" → "Apr-26". */
export function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return `${MONTHS[(m || 1) - 1]}-${String(y).slice(2)}`;
}

/** The month before today's: the one being closed. */
export function closingMonth(today = new Date()): string {
  const d = new Date(Date.UTC(today.getFullYear(), today.getMonth() - 1, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** "2026-11" → "November 2026". */
export function monthLong(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return `${FULL_MONTHS[(m || 1) - 1]} ${y}`;
}

const FULL_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** The MIS email's subject: "Acme | MIS April 2026 | EBITDA ₹62,50,000" (exact, owner 1 Dec 2026). Shared by the email and the compose dialog. */
export function misEmailSubject(s: { orgName: string; month: string; statement: { ebitda: number } }): string {
  const [y, m] = s.month.split('-').map(Number);
  return `${s.orgName} | MIS ${FULL_MONTHS[(m || 1) - 1]} ${y} | EBITDA ${exact(s.statement.ebitda)}`;
}
