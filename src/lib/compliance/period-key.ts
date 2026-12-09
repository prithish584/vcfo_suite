import { COMPLIANCE_OBLIGATIONS } from '@/lib/compliance/obligations-seed';
import { fyKeyForIso, isFyKey } from '@/lib/statutory-calendar/fy';

/**
 * THE PERIOD KEY — one string that names "this obligation, for this period", so a row from another
 * source (the onboarding tracker import, the SharePoint evidence crawl, the GSTZen return matcher)
 * finds the same statutory filing the calendar generated.
 *
 * There are three shapes:
 *   - `obligation|m|YYYY-MM` for a filing that covers one calendar month,
 *   - `obligation|p|YYYY-MM-DD` for any other filing with a period, keyed by the last day of the
 *     period (a quarter, a half-year or a financial year),
 *   - `obligation|fy|YYYY-YY` for a filing with no period at all (advance tax, DIR-3 KYC, DPT-3,
 *     MSME-1 today), keyed by the financial year its due date falls in.
 *
 * The key never reads a label. Period labels such as "Sept 2026" or "FY 2026-27 (Short)" depend on
 * how they were printed, so two rows for the same filing could disagree on them; dates cannot.
 */

export type PeriodKeyKind = 'm' | 'p' | 'fy';

export interface ParsedPeriodKey {
  obligationId: string;
  kind: PeriodKeyKind;
  /** "2026-04" for `m`, "2026-06-30" for `p` and "2026-27" for `fy`. */
  value: string;
}

/** The columns of a `compliance_instances` row that the key is built from. */
export interface InstancePeriodFields {
  obligationId: string;
  dueDate: string;
  periodStart?: string | null;
  periodEnd?: string | null;
}

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;
const ISO_DATE = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/** How often each catalogue obligation recurs, so a one-month financial year is not taken for a month. */
const FREQUENCY = new Map(COMPLIANCE_OBLIGATIONS.map((o) => [o.id, o.frequency] as const));

function checkObligation(obligationId: string): string {
  const id = obligationId.trim();
  if (!id || id.includes('|')) throw new Error(`invalid obligation id for a period key: "${obligationId}"`);
  return id;
}

function isoDate(value: string, what: string): string {
  const iso = value.slice(0, 10);
  if (!ISO_DATE.test(iso)) throw new Error(`invalid ${what} for a period key: "${value}"`);
  return iso;
}

/** `obligation|m|YYYY-MM`. The month may be given as "2026-04" or as any date inside it. */
export function monthlyPeriodKey(obligationId: string, month: string): string {
  const value = MONTH.test(month) ? month : isoDate(month, 'month').slice(0, 7);
  return `${checkObligation(obligationId)}|m|${value}`;
}

/** `obligation|p|YYYY-MM-DD`, keyed by the last day of the period. */
export function periodEndKey(obligationId: string, periodEnd: string): string {
  return `${checkObligation(obligationId)}|p|${isoDate(periodEnd, 'period end')}`;
}

/** `obligation|fy|YYYY-YY`, for a filing with no period. */
export function fyPeriodKey(obligationId: string, fy: string): string {
  if (!isFyKey(fy)) throw new Error(`invalid financial year for a period key: "${fy}"`);
  return `${checkObligation(obligationId)}|fy|${fy}`;
}

/** The financial year ("2026-27") an ISO date falls in. */
export function fyOfDate(iso: string): string {
  return fyKeyForIso(isoDate(iso, 'date'));
}

/** Splits a key back into its parts, or null when the text is not a well-formed key. */
export function parsePeriodKey(key: string): ParsedPeriodKey | null {
  const parts = key.split('|');
  if (parts.length !== 3 || !parts[0]) return null;
  const [obligationId, kind, value] = parts as [string, string, string];
  if (kind === 'm' && MONTH.test(value)) return { obligationId, kind, value };
  if (kind === 'p' && ISO_DATE.test(value)) return { obligationId, kind, value };
  if (kind === 'fy' && isFyKey(value)) return { obligationId, kind, value };
  return null;
}

/**
 * The key of one generated filing (`compliance_instances` row). A period inside one calendar month
 * gives the monthly key, unless the catalogue says the obligation is not monthly (a company
 * incorporated on 1 March has a first financial year of one month). Any other period gives the
 * period-end key. A filing with no period gives the financial year of its due date.
 */
export function periodKeyForInstance(row: InstancePeriodFields): string {
  const start = row.periodStart ? isoDate(row.periodStart, 'period start') : null;
  const end = row.periodEnd ? isoDate(row.periodEnd, 'period end') : null;
  if (start && end && start.slice(0, 7) === end.slice(0, 7)) {
    const frequency = FREQUENCY.get(row.obligationId);
    if (frequency === undefined || frequency === 'monthly') return monthlyPeriodKey(row.obligationId, start);
  }
  if (end) return periodEndKey(row.obligationId, end);
  return fyPeriodKey(row.obligationId, fyOfDate(row.dueDate));
}
