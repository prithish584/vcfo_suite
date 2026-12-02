import 'server-only';
import { and, eq, gte, lte } from 'drizzle-orm';
import { db } from '@/db/client';
import { fxRates } from '@/db/schema';
import type { AuthContext } from '@/auth/guards';
import { previousMonthKey, type MonthRate, type UsdRates } from '@/lib/mis/currency';
import { fyMonths } from '@/lib/mis/ytd';
import { pickRateInForce } from '../receivables/fx';
import { scopedBook } from './shared';

/**
 * MIS — the INR-per-USD rates that turn a month into US dollars (src/lib/mis/currency.ts), read from
 * the firm's daily reference rates (`fx_rates`: FBIL, the ECB fallback, or a manager's manual rate,
 * which wins for its day). For each month: the **average** is the mean of the month's daily rates in
 * force; the **month-end** rate is the rate in force on the last day with one, up to ten days before
 * the month ended. A month with no daily rate at all has none, and is shown in INR.
 */

const LOOKBACK_DAYS = 10;

function lastDay(month: string): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${month}-${String(d).padStart(2, '0')}`;
}

function shiftDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

type RateRow = {
  currency: string;
  rateDate: string;
  rate: string;
  source: string;
};

/** The month rates from daily rows (pure; exported for the tests). */
export function monthRatesFrom(rows: RateRow[], months: string[]): UsdRates {
  const byDay = new Map<string, RateRow[]>();
  for (const r of rows) {
    const day = String(r.rateDate).slice(0, 10);
    byDay.set(day, [...(byDay.get(day) ?? []), r]);
  }
  const daily = [...byDay.entries()]
    .map(([day, rs]) => ({ day, rate: pickRateInForce(rs)?.rate ?? null }))
    .filter((d): d is { day: string; rate: number } => d.rate !== null && d.rate > 0)
    .sort((a, b) => a.day.localeCompare(b.day));
  const out: UsdRates = {};
  for (const m of months) {
    const inMonth = daily.filter((d) => d.day.startsWith(`${m}-`));
    const end = lastDay(m);
    const close = [...daily].reverse().find((d) => d.day <= end && d.day >= shiftDays(end, -LOOKBACK_DAYS));
    out[m] =
      inMonth.length && close
        ? ({
            avg: inMonth.reduce((t, d) => t + d.rate, 0) / inMonth.length,
            close: close.rate,
          } satisfies MonthRate)
        : null;
  }
  return out;
}

/** SYSTEM (no AuthContext): the USD rates of the given months. */
export async function systemUsdRates(months: string[]): Promise<UsdRates> {
  if (!months.length) return {};
  const sorted = [...months].sort();
  const rows = await db
    .select({
      currency: fxRates.currency,
      rateDate: fxRates.rateDate,
      rate: fxRates.rate,
      source: fxRates.source,
    })
    .from(fxRates)
    .where(and(eq(fxRates.currency, 'USD'), gte(fxRates.rateDate, shiftDays(`${sorted[0]}-01`, -LOOKBACK_DAYS)), lte(fxRates.rateDate, lastDay(sorted.at(-1)!))));
  return monthRatesFrom(rows as RateRow[], sorted);
}

/** The USD rates a month's dashboard needs: the financial year so far and the month before. */
export function ratesNeededFor(month: string): string[] {
  return [...new Set([previousMonthKey(month), ...fyMonths(month)])];
}

/** GET …/fx: the rates for one month of a book the caller may read. */
export async function getUsdRates(ctx: AuthContext, bookId: string, month: string): Promise<UsdRates> {
  await scopedBook(ctx, bookId);
  return systemUsdRates(ratesNeededFor(month));
}
