import { fyPeriodKey, monthlyPeriodKey, periodEndKey } from '@/lib/compliance/period-key';
import { periodShapeFor } from '@/lib/onboarding/tracker/resolve';
import type { PeriodShape } from '@/lib/onboarding/tracker/types';

/**
 * PAST FILINGS (filed before go-live). A person names a filing and any month of the period it
 * covers; this module turns that into the period the calendar would use (`period-key.ts`), so a
 * history row and a calendar row for the same filing get the same key.
 *
 * Pure: no database and no network, so the page may import it too.
 */

export interface HistoryPeriod {
  shape: PeriodShape;
  periodKey: string;
  /** "Mar 2026", "Q4 2025-26", "H2 2025-26" or "FY 2025-26". */
  periodLabel: string;
  periodStart: string;
  periodEnd: string;
}

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n: number) => String(n).padStart(2, '0');

/** True for "YYYY-MM" with a real month. */
export function isMonth(value: string): boolean {
  const m = /^(\d{4})-(\d{2})$/.exec(value);
  return Boolean(m) && Number(m![2]) >= 1 && Number(m![2]) <= 12 && Number(m![1]) >= 1990;
}

function lastDayOf(year: number, month: number): string {
  const day = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return `${year}-${pad(month)}-${pad(day)}`;
}

/** The first year of the Indian financial year a month falls in (April starts it). */
function fyStartYear(year: number, month: number): number {
  return month >= 4 ? year : year - 1;
}

function fyText(startYear: number): string {
  return `${startYear}-${pad((startYear + 1) % 100)}`;
}

/**
 * The period of `obligationId` that contains `month` ("2026-03"), or null when the month is not
 * a month or the obligation is not in the catalogue.
 */
export function historyPeriodOf(obligationId: string, month: string): HistoryPeriod | null {
  if (!isMonth(month)) return null;
  const shape = periodShapeFor(obligationId);
  if (!shape) return null;
  const year = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  const fy = fyStartYear(year, m);

  switch (shape) {
    case 'month':
      return {
        shape,
        periodKey: monthlyPeriodKey(obligationId, month),
        periodLabel: `${MONTHS_SHORT[m - 1]} ${year}`,
        periodStart: `${month}-01`,
        periodEnd: lastDayOf(year, m),
      };
    case 'quarter': {
      // Q1 is April to June, so the financial-year quarter is (month - 4) / 3, wrapped.
      const q = Math.floor(((m + 8) % 12) / 3) + 1;
      const endMonth = ((q * 3 + 2) % 12) + 1;
      const endYear = endMonth <= 3 ? fy + 1 : fy;
      const startMonth = endMonth - 2;
      return {
        shape,
        periodKey: periodEndKey(obligationId, lastDayOf(endYear, endMonth)),
        periodLabel: `Q${q} ${fyText(fy)}`,
        periodStart: `${endYear}-${pad(startMonth)}-01`,
        periodEnd: lastDayOf(endYear, endMonth),
      };
    }
    case 'half': {
      const first = m >= 4 && m <= 9;
      const end = first ? lastDayOf(fy, 9) : lastDayOf(fy + 1, 3);
      return {
        shape,
        periodKey: periodEndKey(obligationId, end),
        periodLabel: `H${first ? 1 : 2} ${fyText(fy)}`,
        periodStart: first ? `${fy}-04-01` : `${fy}-10-01`,
        periodEnd: end,
      };
    }
    case 'fy-end':
      return {
        shape,
        periodKey: periodEndKey(obligationId, `${fy + 1}-03-31`),
        periodLabel: `FY ${fyText(fy)}`,
        periodStart: `${fy}-04-01`,
        periodEnd: `${fy + 1}-03-31`,
      };
    case 'due-fy':
      return {
        shape,
        periodKey: fyPeriodKey(obligationId, fyText(fy)),
        periodLabel: `FY ${fyText(fy)}`,
        periodStart: `${fy}-04-01`,
        periodEnd: `${fy + 1}-03-31`,
      };
  }
}

/** True when the whole period ends before the go-live day (the first of the go-live month). */
export function endsBeforeGoLive(period: Pick<HistoryPeriod, 'periodEnd'>, goLive: string): boolean {
  return period.periodEnd < goLive.slice(0, 10);
}

/**
 * The label and dates of a stored key, for a tracker row saved to history. The tracker resolve
 * already built the key; this gives its label and dates. Null for a key that is not well formed.
 */
export function historyPeriodOfKey(periodKey: string): { periodLabel: string; periodStart: string | null; periodEnd: string } | null {
  const [obligationId, kind, value] = periodKey.split('|');
  if (!obligationId || !kind || !value) return null;
  if (kind === 'm' && isMonth(value)) {
    const year = Number(value.slice(0, 4));
    const m = Number(value.slice(5, 7));
    return { periodLabel: `${MONTHS_SHORT[m - 1]} ${year}`, periodStart: `${value}-01`, periodEnd: lastDayOf(year, m) };
  }
  if (kind === 'p' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const same = historyPeriodOf(obligationId, value.slice(0, 7));
    if (same && same.periodKey === periodKey) return { periodLabel: same.periodLabel, periodStart: same.periodStart, periodEnd: same.periodEnd };
    const label = `Period to ${Number(value.slice(8, 10))} ${MONTHS_SHORT[Number(value.slice(5, 7)) - 1]} ${value.slice(0, 4)}`;
    return { periodLabel: label, periodStart: null, periodEnd: value };
  }
  if (kind === 'fy' && /^\d{4}-\d{2}$/.test(value)) {
    const start = Number(value.slice(0, 4));
    return { periodLabel: `FY ${value}`, periodStart: `${start}-04-01`, periodEnd: `${start + 1}-03-31` };
  }
  return null;
}
