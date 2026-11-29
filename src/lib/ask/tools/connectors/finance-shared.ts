import { maskIdentityNumbers, maskIdentityValue } from '@/lib/ask/mask';
import { AGEING_BUCKETS, ageingSummary } from '@/lib/receivables/ageing';
import type { StaffData, StaffEngagement } from '../staff';

/**
 * Helpers shared by the Zoho and Tally read tools (Phase 3 connectors). Amounts are worked out
 * here, in code, and handed to the model already formatted, so the model never adds anything up.
 */

const INR = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });

/** "₹12,34,568". */
export function inr(value: number): string {
  return INR.format(Number.isFinite(value) ? value : 0);
}

/** An amount in its own currency, "USD 1,200.00", or rupees when it is INR or unknown. */
export function amountIn(value: number, currency: string | null | undefined): string {
  const code = currency?.trim().toUpperCase();
  if (!code || code === 'INR') return inr(value);
  return `${code} ${value.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export const round2 = (n: number) => Math.round(n * 100) / 100;

/** A GSTIN or PAN field: only the last four characters stay readable. */
export function maskId(value: string | null | undefined): string | null {
  const v = value?.trim();
  return v ? maskIdentityValue(v) : null;
}

/** A free-text field (a name, a reference) with any identity number in it masked. */
export function maskText(value: string | null | undefined): string | null {
  const v = value?.trim();
  return v ? maskIdentityNumbers(v) : null;
}

export function stringArg(input: Record<string, unknown>, key: string): string | null {
  const v = input[key];
  return typeof v === 'string' && v.trim() ? v.trim() : null;
}

/** The engagement a company name, slug or id points at, among the caller's own engagements. */
export function findCompany(data: StaffData, key: string | null): StaffEngagement | undefined {
  const q = key?.trim().toLowerCase();
  if (!q) return undefined;
  return (
    data.engagements.find((e) => [e.engagement.id, e.engagement.slug, e.dbId].some((k) => k?.toLowerCase() === q)) ??
    data.engagements.find((e) => e.engagement.companyName.toLowerCase().includes(q))
  );
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^(\d{4})-(\d{2})$/;
const MAX_DAYS = 400;

const iso = (d: Date) => d.toISOString().slice(0, 10);

/**
 * The period a read covers. `month` ("2026-10") wins; otherwise `from` and `to` (YYYY-MM-DD);
 * otherwise the last `defaultDays` days to today. A range longer than 400 days or backwards is
 * refused, as the Sync from Zoho screen refuses it.
 */
export function periodOf(input: Record<string, unknown>, now: Date, defaultDays = 90): { from: string; to: string } | { error: 'bad_period' } {
  const month = stringArg(input, 'month');
  if (month) {
    const m = MONTH.exec(month);
    if (!m) return { error: 'bad_period' };
    const y = Number(m[1]);
    const mo = Number(m[2]);
    if (mo < 1 || mo > 12) return { error: 'bad_period' };
    return { from: iso(new Date(Date.UTC(y, mo - 1, 1))), to: iso(new Date(Date.UTC(y, mo, 0))) };
  }
  const from = stringArg(input, 'from');
  const to = stringArg(input, 'to') ?? iso(now);
  if ((from && !ISO_DAY.test(from)) || !ISO_DAY.test(to)) return { error: 'bad_period' };
  const start = from ?? iso(new Date(Date.parse(`${to}T00:00:00Z`) - defaultDays * 86_400_000));
  const days = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000;
  if (!Number.isFinite(days) || days < 0 || days > MAX_DAYS) return { error: 'bad_period' };
  return { from: start, to };
}

export interface AgeingBucketOut {
  label: string;
  amount: string;
  /** Rupees behind `amount`, for the bars. */
  value: number;
  count: number;
}

/**
 * Open amounts by days past due (the receivables buckets: not yet due, 0–30, 31–60, 61–90, over
 * 90), with the total. Rows with no due date count from their own date.
 */
export function ageingOf(rows: ReadonlyArray<{ dueDate: string; amountInr: number }>, today: string): { buckets: AgeingBucketOut[]; total: { amount: string; value: number; count: number } } {
  const summary = ageingSummary(
    rows.map((r) => ({ status: 'open' as const, dueDate: r.dueDate, amountInr: r.amountInr })),
    today,
  );
  return {
    buckets: AGEING_BUCKETS.map(({ bucket, label }) => ({ label, amount: inr(summary[bucket].inr), value: summary[bucket].inr, count: summary[bucket].count })),
    total: { amount: inr(summary.total.inr), value: summary.total.inr, count: summary.total.count },
  };
}

export const todayOf = (now: Date) => iso(now);
