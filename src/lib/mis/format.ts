/**
 * MIS — number and month formatting for the page, the email and the Excel pack (Indian grouping, lakhs and crores, YYYY-MM).
 */

const INR = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 });
const INR2 = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2, minimumFractionDigits: 0 });

/** ₹ with Indian grouping: 5,24,16,884. */
export function rupees(n: number | null | undefined, decimals = false): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '–';
  return `₹${(decimals ? INR2 : INR).format(n)}`;
}

/** Short form for tiles: ₹5.24 Cr, ₹97.7 L, ₹8,500. */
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

/** The MIS email's subject: "Acme | MIS April 2026 | EBITDA ₹62.5 L". Shared by the email and the compose dialog. */
export function misEmailSubject(s: { orgName: string; month: string; statement: { ebitda: number } }): string {
  const [y, m] = s.month.split('-').map(Number);
  return `${s.orgName} | MIS ${FULL_MONTHS[(m || 1) - 1]} ${y} | EBITDA ${short(s.statement.ebitda)}`;
}
