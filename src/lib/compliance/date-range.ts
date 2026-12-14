/**
 * The Date Range filter of the Filings pages (owner, 14 Dec 2026, modelled on the Date Range list
 * of Zoho Books' reports). A range is two ISO dates, both inclusive, and the filings it shows are
 * the ones whose due date falls inside it.
 *
 * Quarters and years are the Indian financial year's: the year runs from 1 April to 31 March, and
 * Q1 is April to June. A week runs from Monday to Sunday. Every date here is a plain `YYYY-MM-DD`
 * string worked out in UTC, so a time zone never moves a day; the caller passes today's date in IST.
 */

export type DateRangeKey =
  | 'today'
  | 'this_week'
  | 'this_month'
  | 'month_to_date'
  | 'this_quarter'
  | 'quarter_to_date'
  | 'this_year'
  | 'year_to_date'
  | 'previous_day'
  | 'previous_week'
  | 'previous_month'
  | 'previous_quarter'
  | 'previous_year'
  | 'custom';

export interface DateRange {
  key: DateRangeKey;
  /** First day, `YYYY-MM-DD`, inclusive. */
  from: string;
  /** Last day, `YYYY-MM-DD`, inclusive. */
  to: string;
}

/** The list in the menu, in Zoho's order. */
export const DATE_RANGE_OPTIONS: readonly { key: DateRangeKey; label: string }[] = [
  { key: 'today', label: 'Today' },
  { key: 'this_week', label: 'This Week' },
  { key: 'this_month', label: 'This Month' },
  { key: 'month_to_date', label: 'Month To Date' },
  { key: 'this_quarter', label: 'This Quarter' },
  { key: 'quarter_to_date', label: 'Quarter To Date' },
  { key: 'this_year', label: 'This Year' },
  { key: 'year_to_date', label: 'Year To Date' },
  { key: 'previous_day', label: 'Previous Day' },
  { key: 'previous_week', label: 'Previous Week' },
  { key: 'previous_month', label: 'Previous Month' },
  { key: 'previous_quarter', label: 'Previous Quarter' },
  { key: 'previous_year', label: 'Previous Year' },
  { key: 'custom', label: 'Custom' },
];

/** The range a page opens on. */
export const DEFAULT_DATE_RANGE_KEY: Exclude<DateRangeKey, 'custom'> = 'this_month';

/** A custom range may span at most this many financial years, so a page never loads more than that. */
export const MAX_RANGE_YEARS = 5;

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;

export function isDateRangeKey(value: string | null | undefined): value is DateRangeKey {
  return DATE_RANGE_OPTIONS.some((o) => o.key === value);
}

export function dateRangeLabel(key: DateRangeKey): string {
  return DATE_RANGE_OPTIONS.find((o) => o.key === key)?.label ?? 'Custom';
}

/* ------------------------------------------------------------------ dates */

function toDate(iso: string): Date {
  return new Date(`${iso}T00:00:00Z`);
}

function toIso(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** A valid calendar date (`2026-02-30` is not). */
export function isIsoDate(value: string | null | undefined): value is string {
  if (!value || !ISO.test(value)) return false;
  const d = toDate(value);
  return !Number.isNaN(d.getTime()) && toIso(d) === value;
}

export function addDays(iso: string, days: number): string {
  return toIso(new Date(toDate(iso).getTime() + days * DAY_MS));
}

function daysInMonth(year: number, month1: number): number {
  return new Date(Date.UTC(year, month1, 0)).getUTCDate();
}

function ymd(iso: string): [number, number, number] {
  return [Number(iso.slice(0, 4)), Number(iso.slice(5, 7)), Number(iso.slice(8, 10))];
}

function iso(year: number, month1: number, day: number): string {
  return `${year}-${String(month1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function monthStart(d: string): string {
  const [y, m] = ymd(d);
  return iso(y, m, 1);
}

function monthEnd(d: string): string {
  const [y, m] = ymd(d);
  return iso(y, m, daysInMonth(y, m));
}

function isMonthEnd(d: string): boolean {
  return d === monthEnd(d);
}

/** The same day `n` months later (or earlier), kept inside the month: 31 Mar + 1 month is 30 Apr. */
export function addMonths(d: string, n: number): string {
  const [y, m, day] = ymd(d);
  const t = y * 12 + (m - 1) + n;
  const ny = Math.floor(t / 12);
  const nm = (t - ny * 12) + 1;
  return iso(ny, nm, Math.min(day, daysInMonth(ny, nm)));
}

/** The financial year a date belongs to, by its start year (`2026` for FY 2026-27). */
export function fyStartOfIso(d: string): number {
  const [y, m] = ymd(d);
  return m >= 4 ? y : y - 1;
}

export function fyBounds(startYear: number): { from: string; to: string } {
  return { from: iso(startYear, 4, 1), to: iso(startYear + 1, 3, 31) };
}

/** The first day of the financial-year quarter of a date (1 Apr, 1 Jul, 1 Oct or 1 Jan). */
function quarterStart(d: string): string {
  const [y, m] = ymd(d);
  const startMonth = m >= 4 ? 4 + Math.floor((m - 4) / 3) * 3 : 1;
  return iso(y, startMonth, 1);
}

function quarterEnd(d: string): string {
  return addDays(addMonths(quarterStart(d), 3), -1);
}

/** Monday of the week of a date. */
function weekStart(d: string): string {
  const dow = toDate(d).getUTCDay(); // 0 = Sunday
  return addDays(d, -((dow + 6) % 7));
}

/* --------------------------------------------------------------- presets */

/** The two dates of a preset on the given day. `custom` has no dates of its own and falls back to this month. */
export function resolvePreset(key: DateRangeKey, today: string): { from: string; to: string } {
  switch (key) {
    case 'today':
      return { from: today, to: today };
    case 'this_week':
      return { from: weekStart(today), to: addDays(weekStart(today), 6) };
    case 'month_to_date':
      return { from: monthStart(today), to: today };
    case 'this_quarter':
      return { from: quarterStart(today), to: quarterEnd(today) };
    case 'quarter_to_date':
      return { from: quarterStart(today), to: today };
    case 'this_year':
      return fyBounds(fyStartOfIso(today));
    case 'year_to_date':
      return { from: fyBounds(fyStartOfIso(today)).from, to: today };
    case 'previous_day':
      return { from: addDays(today, -1), to: addDays(today, -1) };
    case 'previous_week': {
      const start = addDays(weekStart(today), -7);
      return { from: start, to: addDays(start, 6) };
    }
    case 'previous_month': {
      const start = addMonths(monthStart(today), -1);
      return { from: start, to: monthEnd(start) };
    }
    case 'previous_quarter': {
      const start = addMonths(quarterStart(today), -3);
      return { from: start, to: quarterEnd(start) };
    }
    case 'previous_year':
      return fyBounds(fyStartOfIso(today) - 1);
    case 'this_month':
    case 'custom':
    default:
      return { from: monthStart(today), to: monthEnd(today) };
  }
}

export function presetRange(key: Exclude<DateRangeKey, 'custom'>, today: string): DateRange {
  return { key, ...resolvePreset(key, today) };
}

/** Whole periods first, so 1 Dec reads as "Today" and not "Month To Date". */
const MATCH_ORDER: DateRangeKey[] = [
  'today',
  'previous_day',
  'this_week',
  'previous_week',
  'this_month',
  'previous_month',
  'this_quarter',
  'previous_quarter',
  'this_year',
  'previous_year',
  'month_to_date',
  'quarter_to_date',
  'year_to_date',
];

/** Two dates as a range, named by the preset that gives the same dates today, else Custom. */
export function rangeFromDates(from: string, to: string, today: string): DateRange {
  const [a, b] = from <= to ? [from, to] : [to, from];
  for (const key of MATCH_ORDER) {
    const r = resolvePreset(key, today);
    if (r.from === a && r.to === b) return { key, from: a, to: b };
  }
  return { key: 'custom', from: a, to: b };
}

/** Keep a custom range within MAX_RANGE_YEARS financial years, cutting from its start. */
function clampSpan(from: string, to: string): { from: string; to: string } {
  const firstFy = fyStartOfIso(to) - (MAX_RANGE_YEARS - 1);
  return fyStartOfIso(from) < firstFy ? { from: fyBounds(firstFy).from, to } : { from, to };
}

/**
 * The range in a page's URL: `?range=` names a preset, and `?range=custom&from=&to=` a custom
 * range. Anything else is `null`, so the page can try older links before its default.
 */
export function parseDateRange(input: { range?: string | null; from?: string | null; to?: string | null }, today: string): DateRange | null {
  const key = input.range?.trim();
  if (!isDateRangeKey(key)) return null;
  if (key !== 'custom') return presetRange(key, today);
  if (!isIsoDate(input.from) || !isIsoDate(input.to)) return null;
  const r = rangeFromDates(input.from, input.to, today);
  if (r.key !== 'custom') return r;
  return { key: 'custom', ...clampSpan(r.from, r.to) };
}

/** The URL params of a range: a preset is one word, a custom range carries its dates. */
export function dateRangeParams(range: DateRange): { range: string; from: string | null; to: string | null } {
  return range.key === 'custom' ? { range: 'custom', from: range.from, to: range.to } : { range: range.key, from: null, to: null };
}

/* ------------------------------------------------------------- stepping */

type Step = { months: number } | { days: number };

function stepOf(range: DateRange): Step {
  switch (range.key) {
    case 'today':
    case 'previous_day':
      return { days: 1 };
    case 'this_week':
    case 'previous_week':
      return { days: 7 };
    case 'this_month':
    case 'month_to_date':
    case 'previous_month':
      return { months: 1 };
    case 'this_quarter':
    case 'quarter_to_date':
    case 'previous_quarter':
      return { months: 3 };
    case 'this_year':
    case 'year_to_date':
    case 'previous_year':
      return { months: 12 };
    case 'custom':
    default: {
      // Whole months step by their count; any other span steps by its days.
      if (range.from === monthStart(range.from) && isMonthEnd(range.to)) {
        const [fy, fm] = ymd(range.from);
        const [ty, tm] = ymd(range.to);
        return { months: (ty - fy) * 12 + (tm - fm) + 1 };
      }
      return { days: Math.round((toDate(range.to).getTime() - toDate(range.from).getTime()) / DAY_MS) + 1 };
    }
  }
}

/**
 * The range one step earlier (`-1`) or later (`1`): a month moves by a month, a quarter by a
 * quarter, "Month To Date" from 1–14 Dec to 1–14 Nov. The result is named by the preset that gives
 * the same dates today, so the step back from This Month reads "Previous Month".
 */
export function shiftDateRange(range: DateRange, dir: 1 | -1, today: string): DateRange {
  const step = stepOf(range);
  if ('days' in step) return rangeFromDates(addDays(range.from, dir * step.days), addDays(range.to, dir * step.days), today);
  const from = addMonths(range.from, dir * step.months);
  const shiftedTo = addMonths(range.to, dir * step.months);
  const to = isMonthEnd(range.to) ? monthEnd(shiftedTo) : shiftedTo;
  return rangeFromDates(from, to, today);
}

/* ----------------------------------------------------------- read-outs */

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "1 Dec – 31 Dec 2026", "14 Dec 2026", or "30 Mar 2026 – 5 Apr 2026" across years. */
export function rangeDatesLabel(range: Pick<DateRange, 'from' | 'to'>): string {
  const day = (d: string) => `${Number(d.slice(8, 10))} ${MON[Number(d.slice(5, 7)) - 1]}`;
  if (range.from === range.to) return `${day(range.to)} ${range.to.slice(0, 4)}`;
  if (range.from.slice(0, 4) === range.to.slice(0, 4)) return `${day(range.from)} – ${day(range.to)} ${range.to.slice(0, 4)}`;
  return `${day(range.from)} ${range.from.slice(0, 4)} – ${day(range.to)} ${range.to.slice(0, 4)}`;
}

/** "This Month · 1 Dec – 31 Dec 2026"; a custom range shows its dates only. */
export function rangeTitle(range: DateRange): string {
  const dates = rangeDatesLabel(range);
  return range.key === 'custom' ? dates : `${dateRangeLabel(range.key)} · ${dates}`;
}

/** A short key for a file name: `2026-12-01_2026-12-31`. */
export function rangeFileKey(range: Pick<DateRange, 'from' | 'to'>): string {
  return `${range.from}_${range.to}`;
}

/* --------------------------------------------------------------- tests */

/** True when an ISO date or timestamp falls inside the range. */
export function inDateRange(dateIso: string | null | undefined, range: Pick<DateRange, 'from' | 'to'>): boolean {
  if (!dateIso) return false;
  const d = dateIso.slice(0, 10);
  return d >= range.from && d <= range.to;
}

/** Every financial year the range touches, oldest first. */
export function fyStartsInRange(range: Pick<DateRange, 'from' | 'to'>): number[] {
  const out: number[] = [];
  for (let fy = fyStartOfIso(range.from); fy <= fyStartOfIso(range.to); fy += 1) out.push(fy);
  return out;
}

/**
 * The register matrix a range may show: `annual` (months of the year) for a whole financial year
 * or a year to date, `quarterly` (Q1 to Q4) for a whole quarter or a quarter to date, else none.
 */
export function rangeMatrixKind(range: DateRange): 'annual' | 'quarterly' | null {
  const fy = fyBounds(fyStartOfIso(range.from));
  if (range.key === 'year_to_date' || (range.from === fy.from && range.to === fy.to)) return 'annual';
  if (range.key === 'quarter_to_date' || (range.from === quarterStart(range.from) && range.to === quarterEnd(range.from))) return 'quarterly';
  return null;
}

/**
 * Links made before the Date Range filter: `?cadence=monthly|quarterly|annual`, `?period=YYYY-MM`,
 * `?fy=` and `?view=year`. They open the closest range, so saved links keep working. `null` when
 * the link has none of them, or names only the current year.
 */
export function legacyDateRange(
  input: { cadence?: string | null; period?: string | null; fy?: number | null; view?: string | null },
  today: string,
): DateRange | null {
  const period = input.period && /^\d{4}-(0[1-9]|1[0-2])$/.test(input.period) ? input.period : null;
  const fy = input.fy ?? (period ? fyStartOfIso(`${period}-01`) : null);
  if (input.view === 'year' || input.cadence === 'annual') {
    const b = fyBounds(fy ?? fyStartOfIso(today));
    return rangeFromDates(b.from, b.to, today);
  }
  const anchor = period ? `${period}-01` : fy !== null && fy !== fyStartOfIso(today) ? fyBounds(fy).from : null;
  if (input.cadence === 'quarterly') {
    const start = quarterStart(anchor ?? today);
    return rangeFromDates(start, quarterEnd(start), today);
  }
  if (period) return rangeFromDates(`${period}-01`, monthEnd(`${period}-01`), today);
  if (fy !== null && fy !== fyStartOfIso(today)) {
    const b = fyBounds(fy);
    return rangeFromDates(b.from, b.to, today);
  }
  return null;
}
