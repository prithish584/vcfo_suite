import { fyOfDate, fyPeriodKey, monthlyPeriodKey, periodEndKey } from '@/lib/compliance/period-key';
import { COMPLIANCE_OBLIGATIONS } from '@/lib/compliance/obligations-seed';
import type { ComplianceObligation } from '@/lib/compliance/types';
import { todayIsoInIndia } from '@/lib/statutory-calendar/fy';
import { ACTIVITY, ADVANCE_TAX_FAMILY, MSME_FAMILY, aliasKeysOf, createAliasLookup } from './aliases';
import type {
  AliasRecord,
  ImportRowOutcome,
  InstanceForMatch,
  ParsedTracker,
  PeriodShape,
  ResolvedTracker,
  ResolvedTrackerRow,
  TrackerRow,
  TrackerSummary,
} from './types';

/**
 * TRACKER RESOLVE — turns parsed tracker rows into one outcome each (plan M3).
 *
 * For every row it:
 *   1. finds the obligation or activity through the aliases (firm aliases first, then defaults),
 *   2. builds the period key the calendar uses (`src/lib/compliance/period-key.ts`),
 *   3. applies the track-from floor of plan M1: a monthly row is kept when its month is on or after
 *      the track-from month; any other row is kept when its due date is on or after the first day
 *      of the month after it. A non-monthly row whose key the calendar already holds is kept too,
 *      because the generator's due date can differ from the one typed in the tracker,
 *   4. merges a block that collapses (the labour registers) into one row per sheet,
 *   5. removes carried-over repeats: a row with a filed date wins over rows without one, and two
 *      different filed dates for one filing are a conflict that nobody overwrites,
 *   6. when the calendar rows are given (the preview), compares with them: the same date already
 *      filed is `already_filed`, a different one is a `conflict`.
 *
 * The publish step sets `filed` itself; this module never writes anything.
 */

type CatalogueEntry = Pick<ComplianceObligation, 'id' | 'frequency' | 'triggerType' | 'dueRule'>;

/**
 * Period shapes of the obligations plan M2 adds to the catalogue. They are used only while an id is
 * not in the catalogue yet; once it is, the catalogue's own rule decides. The generator must give
 * the quarterly and half-yearly ones a period end, so their keys meet.
 */
export const PLANNED_OBLIGATION_SHAPES: Readonly<Record<string, PeriodShape>> = {
  'it-tds-24q': 'quarter',
  'it-tds-26q': 'quarter',
  'it-tds-27q': 'quarter',
  'it-tcs-27eq': 'quarter',
  'it-tds-cert-16a': 'quarter',
  'it-sft': 'fy-end',
  'it-tp-3ceaa': 'fy-end',
  'it-tp-3ceb': 'fy-end',
  'it-tax-audit': 'fy-end',
  'gst-gstr-9c': 'fy-end',
  'pt-monthly': 'month',
  'payroll-nps': 'month',
  'labour-registers': 'month',
  'stpi-mpr': 'month',
  'stpi-softex': 'month',
  'mca-pas-6': 'half',
  'dgft-iec-update': 'due-fy',
  'posh-annual': 'due-fy',
  // Owner answers (9 Dec 2026).
  'it-gratuity-trust-itr': 'fy-end',
  'it-tp-3cefa': 'fy-end',
  'apr-annual': 'fy-end',
  'pt-annual': 'due-fy',
  'labour-integrated-annual-return': 'due-fy',
  'labour-esi-payment': 'month',
  'lwf-annual': 'due-fy',
  'labour-holiday-list': 'due-fy',
};

/** Period shapes of the activity master rows the default aliases use. */
export const ACTIVITY_SHAPES: Readonly<Record<string, PeriodShape>> = {
  [ACTIVITY.payroll]: 'month',
  [ACTIVITY.vendorPayments]: 'month',
  [ACTIVITY.poshMeeting]: 'quarter',
  [ACTIVITY.apr]: 'due-fy',
  [ACTIVITY.lutRenewal]: 'due-fy',
  [ACTIVITY.shopsRenewal]: 'due-fy',
  [ACTIVITY.tradeLicence]: 'due-fy',
};

/**
 * How the generator periods an obligation, read from its catalogue rule: monthly rows by month,
 * financial-year rows by the year's end, fixed calendar dates with no period by the year of the
 * due date, and the rest by their quarter or half-year end.
 */
export function shapeOfObligation(o: Omit<CatalogueEntry, 'id'>): PeriodShape {
  if (o.frequency === 'monthly') return 'month';
  if (o.triggerType === 'fy_end') return 'fy-end';
  if (o.dueRule.kind === 'fixed-calendar-date') return 'due-fy';
  if (o.frequency === 'quarterly') return 'quarter';
  if (o.frequency === 'half-yearly') return 'half';
  return 'fy-end';
}

/** The period shape of an obligation id, from the catalogue or the planned list; null when unknown. */
export function periodShapeFor(obligationId: string, catalogue: readonly CatalogueEntry[] = COMPLIANCE_OBLIGATIONS): PeriodShape | null {
  const entry = catalogue.find((o) => o.id === obligationId);
  if (entry) return shapeOfObligation(entry);
  return PLANNED_OBLIGATION_SHAPES[obligationId] ?? null;
}

// ---- Dates (plain ISO strings, so no time zone can move a day) ----

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const pad = (n: number) => String(n).padStart(2, '0');

/** "2026-04" moved by `n` months. */
function addMonths(month: string, n: number): string {
  const total = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + n;
  return `${Math.floor(total / 12)}-${pad((total % 12) + 1)}`;
}

function lastDayOf(month: string): string {
  const day = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
  return `${month}-${pad(day)}`;
}

/** "6 Jul 2026". */
export function formatIsoDay(iso: string): string {
  return `${Number(iso.slice(8, 10))} ${MONTHS_SHORT[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
}

/** "April 2026". */
export function formatMonth(month: string): string {
  return `${MONTHS_LONG[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;
}

/** The track-from month, "2026-04", from "2026-04" or any date in that month. */
export function trackFromMonth(value: string): string {
  const m = /^(\d{4})-(0[1-9]|1[0-2])(?:-\d{2})?$/.exec(value.trim());
  if (!m) throw new Error(`invalid track-from month: "${value}"`);
  return `${m[1]}-${m[2]}`;
}

// ---- Periods ----

const quarterEndsOfFy = (startYear: number) => [`${startYear}-06-30`, `${startYear}-09-30`, `${startYear}-12-31`, `${startYear + 1}-03-31`];
const halfEndsOfFy = (startYear: number) => [`${startYear}-09-30`, `${startYear + 1}-03-31`];

/** The latest date in `dates` that is before `ref` (or on it, when `inclusive`). */
function latestBefore(dates: string[], ref: string, inclusive: boolean): string | null {
  const fit = dates.filter((d) => (inclusive ? d <= ref : d < ref)).sort();
  return fit.length ? fit[fit.length - 1]! : null;
}

function candidateYears(ref: string): number[] {
  const year = Number(ref.slice(0, 4));
  return [year - 2, year - 1, year, year + 1];
}

/** The quarter number a row names: "Form 24Q_Q4", "TDS Return Filing - Q2", "Quarter 3". */
export function quarterIn(text: string): number | null {
  const m = /(?:^|[^a-z0-9])q([1-4])(?![0-9])/i.exec(text) ?? /(?:quarter|qtr)\s*[-_.]?\s*([1-4])(?![0-9])/i.exec(text);
  return m ? Number(m[1]) : null;
}

/** The financial year a row names ("ROC - Filing for FY 2024-25"), as its start year. */
export function fyStartIn(text: string): number | null {
  const m = /(?:^|[^a-z])f\.?\s*y\.?\s*(20\d{2})\s*[-–/]\s*(\d{2}|20\d{2})(?!\d)/i.exec(text);
  if (!m) return null;
  const start = Number(m[1]);
  const end = Number(m[2]!.slice(-2));
  return (start + 1) % 100 === end ? start : null;
}

function quarterEnd(ref: string, text: string): string | null {
  const q = quarterIn(text);
  const fy = fyStartIn(text);
  if (q && fy !== null) return quarterEndsOfFy(fy)[q - 1]!;
  if (q) return latestBefore(candidateYears(ref).map((y) => quarterEndsOfFy(y)[q - 1]!), ref, true);
  return latestBefore(candidateYears(ref).flatMap(quarterEndsOfFy), ref, false);
}

function halfEnd(ref: string): string | null {
  return latestBefore(candidateYears(ref).flatMap(halfEndsOfFy), ref, false);
}

function fyEnd(ref: string, text: string): string | null {
  const fy = fyStartIn(text);
  if (fy !== null) return `${fy + 1}-03-31`;
  return latestBefore(candidateYears(ref).map((y) => `${y}-03-31`), ref, false);
}

/** The first day of the period that ends on `end`, for the shape. */
function periodStartOf(end: string, shape: PeriodShape): string {
  const months = shape === 'quarter' ? 3 : shape === 'half' ? 6 : 12;
  return `${addMonths(end.slice(0, 7), 1 - months)}-01`;
}

/** Narrows a family id to one catalogue obligation by the row's own words or its reference date. */
function narrowFamily(obligationId: string, text: string, ref: string): string {
  const month = Number(ref.slice(5, 7));
  if (obligationId === ADVANCE_TAX_FAMILY) {
    const q = quarterIn(text) ?? (month >= 4 && month <= 6 ? 1 : month >= 7 && month <= 9 ? 2 : month >= 10 ? 3 : 4);
    return `${ADVANCE_TAX_FAMILY}-q${q}`;
  }
  if (obligationId === MSME_FAMILY) {
    if (/apr\w*\s*(to|-|–)\s*sep|\bh1\b|first half/i.test(text)) return `${MSME_FAMILY}-apr`;
    if (/oct\w*\s*(to|-|–)\s*mar|\bh2\b|second half/i.test(text)) return `${MSME_FAMILY}-oct`;
    // The April to September return is due on 31 October; the October to March one on 30 April.
    return month >= 7 ? `${MSME_FAMILY}-apr` : `${MSME_FAMILY}-oct`;
  }
  return obligationId;
}

/** The period key and the period's first day (null for a filing with no period). */
function keyFor(id: string, shape: PeriodShape, row: Pick<TrackerRow, 'act' | 'form' | 'period' | 'dueOn'>, ref: string): { key: string; start: string | null } | null {
  const text = `${row.act} ${row.form}`;
  switch (shape) {
    case 'month':
      return { key: monthlyPeriodKey(id, row.period), start: `${row.period}-01` };
    case 'quarter': {
      const end = quarterEnd(ref, text);
      return end ? { key: periodEndKey(id, end), start: periodStartOf(end, shape) } : null;
    }
    case 'half': {
      const end = halfEnd(ref);
      return end ? { key: periodEndKey(id, end), start: periodStartOf(end, shape) } : null;
    }
    case 'fy-end': {
      const end = fyEnd(ref, text);
      return end ? { key: periodEndKey(id, end), start: periodStartOf(end, shape) } : null;
    }
    case 'due-fy':
      return { key: fyPeriodKey(id, fyOfDate(row.dueOn ?? ref)), start: null };
  }
}

/**
 * The catalogue obligation and period key of a filing known only by its due date, as a client's
 * calendar workbook gives it (`src/lib/client-calendar/resolve.ts`). A monthly filing is for the
 * month before the month it falls due in; any other is for the last quarter, half-year or year that
 * ended before its due date, the same way a tracker row with a due date is read. Null when the
 * obligation has no known period shape or the date gives no period.
 */
export function keyForDue(
  obligationId: string,
  dueOn: string,
  text: string,
  catalogue: readonly CatalogueEntry[] = COMPLIANCE_OBLIGATIONS,
): { obligationId: string; key: string; start: string | null } | null {
  const target = narrowFamily(obligationId, text, dueOn);
  const shape = periodShapeFor(target, catalogue);
  if (!shape) return null;
  try {
    const keyed = keyFor(target, shape, { act: text, form: '', period: addMonths(dueOn.slice(0, 7), -1), dueOn }, dueOn);
    return keyed ? { obligationId: target, ...keyed } : null;
  } catch {
    return null;
  }
}

// ---- Resolve ----

export interface ResolveTrackerOptions {
  /** The first month the calendar tracks: "2026-04" or "2026-04-01". */
  trackFrom: string;
  /** Firm aliases from `compliance_import_aliases`; they win over the defaults. */
  firmAliases?: readonly AliasRecord[];
  /** The engagement's calendar rows with their period keys. Without them nothing is compared. */
  instances?: readonly InstanceForMatch[];
  /** Today in India, ISO. A filed date after it is refused. */
  today?: string;
  /** The obligation catalogue; the built-in one by default. */
  catalogue?: readonly CatalogueEntry[];
}

interface Work {
  row: TrackerRow;
  out: ResolvedTrackerRow;
  collapse: boolean;
  /** The row stands for a collapsed block, and its note already says whether the block is filed. */
  keepsBlock: boolean;
  notes: string[];
}

const byPosition = (a: Work, b: Work) =>
  a.row.period.localeCompare(b.row.period) || a.row.sheetIndex - b.row.sheetIndex || a.row.rowNumber - b.row.rowNumber;

const where = (w: Work) => `${w.row.sheet.trim()} row ${w.row.rowNumber}`;

function setOutcome(w: Work, outcome: ImportRowOutcome, message: string | null): void {
  w.out.outcome = outcome;
  w.out.message = message;
}

/** Resolves every row of a parsed tracker. Pure: the same input always gives the same output. */
export function resolveTrackerRows(parsed: Pick<ParsedTracker, 'rows' | 'sheets'>, options: ResolveTrackerOptions): ResolvedTracker {
  const trackFrom = trackFromMonth(options.trackFrom);
  const floorDue = `${addMonths(trackFrom, 1)}-01`;
  const today = options.today ?? todayIsoInIndia();
  const catalogue = options.catalogue ?? COMPLIANCE_OBLIGATIONS;
  const lookup = createAliasLookup(options.firmAliases);
  const instances = options.instances ? new Map(options.instances.map((i) => [i.key, i])) : null;

  const work: Work[] = parsed.rows.map((row) => {
    const out: ResolvedTrackerRow = {
      sheet: row.sheet,
      rowNumber: row.rowNumber,
      period: row.period,
      act: row.act,
      form: row.form,
      section: row.section,
      dueRaw: row.dueRaw,
      dueOn: row.dueOn,
      filedRaw: row.filedRaw,
      filedOn: row.filedOn,
      remarks: row.remarks,
      hidden: row.hidden,
      obligationId: null,
      activityKey: null,
      periodKey: null,
      instanceId: null,
      outcome: 'matched',
      message: null,
      aliasRule: null,
      aliasSource: null,
      keptRow: null,
    };
    const w: Work = { row, out, collapse: false, keepsBlock: false, notes: [] };
    const match = lookup(row);
    if (match.rule !== 'none') {
      out.aliasRule = match.rule;
      out.aliasSource = match.source;
    }
    // Sheet M holds the work for month M, which falls due in month M+1.
    const ref = row.dueOn ?? lastDayOf(addMonths(row.period, 1));
    const text = `${row.act} ${row.form}`;

    let target: string | null = null;
    let shape: PeriodShape | null = null;
    if (match.kind === 'obligation') {
      target = narrowFamily(match.obligationId, text, ref);
      out.obligationId = target;
      shape = periodShapeFor(target, catalogue);
      w.collapse = match.collapse;
    } else if (match.kind === 'activity') {
      target = match.activityKey;
      out.activityKey = target;
      shape = ACTIVITY_SHAPES[target] ?? 'month';
      w.collapse = match.collapse;
    }
    const keyed = target && shape ? keyFor(target, shape, row, ref) : null;
    out.periodKey = keyed?.key ?? null;

    if (row.dueError) w.notes.push(`The due date "${row.dueRaw}" is not a real date, so it was not used.`);
    if (shape === 'month' && row.dueOn && row.dueOn < `${row.period}-01`) {
      w.notes.push(`The due date ${formatIsoDay(row.dueOn)} is before ${formatMonth(row.period)}; check that the row is for this month.`);
    }

    const inWindow =
      !target || shape === 'month'
        ? row.period >= trackFrom
        : (row.dueOn ?? ref) >= floorDue || (!!keyed && !!instances?.has(keyed.key));

    if (!inWindow) {
      const kept = out.obligationId && keyed && row.filedOn ? ' It is kept as history when the tracker is published.' : '';
      setOutcome(w, 'before_start', `Before go-live (${formatMonth(trackFrom)}).${kept}`);
    }
    else if (match.kind === 'ignore') setOutcome(w, 'ignored', match.note ?? 'An alias says to ignore this row.');
    else if (match.kind === 'none') setOutcome(w, 'unmapped', match.note);
    else if (!shape) setOutcome(w, 'error', `"${target}" is not in the compliance catalogue, so its period cannot be worked out.`);
    else if (!keyed) setOutcome(w, 'error', 'The period of this row could not be worked out from its dates.');
    else if (row.filedError) setOutcome(w, 'invalid_date', row.filedError);
    else if (row.filedOn && row.filedOn > today) setOutcome(w, 'invalid_date', `The filed date ${formatIsoDay(row.filedOn)} is in the future.`);
    else if (row.filedOn && keyed.start && row.filedOn < keyed.start) {
      setOutcome(w, 'invalid_date', `The filed date ${formatIsoDay(row.filedOn)} is before the period began (${formatIsoDay(keyed.start)}).`);
    }
    return w;
  });

  collapseBlocks(work);
  removeRepeats(work);
  if (instances) compareWithCalendar(work, instances);

  for (const w of work) {
    if (w.out.outcome === 'matched' && !w.out.filedOn && !w.keepsBlock) w.notes.push('No filed date in the tracker, so the filing stays open.');
    const message = [w.out.message, ...w.notes].filter(Boolean).join(' ');
    w.out.message = message || null;
  }
  const rows = work.map((w) => w.out);
  return { rows, summary: summarise(parsed, rows, trackFrom) };
}

/**
 * The labour registers are one filing a month, written as a block of register rows. The block's
 * rows in one sheet become one row: filed on the latest date when every register has a date, and
 * open when any has none. The other rows of the block point at the row that carries the result.
 */
function collapseBlocks(work: Work[]): void {
  const groups = new Map<string, Work[]>();
  for (const w of work) {
    if (!w.collapse || !w.out.periodKey) continue;
    if (w.out.outcome !== 'matched' && w.out.outcome !== 'invalid_date') continue;
    const key = `${w.row.sheetIndex}|${w.out.periodKey}`;
    groups.set(key, [...(groups.get(key) ?? []), w]);
  }
  for (const members of groups.values()) {
    if (members.length < 2) continue;
    const kept = members.find((m) => m.out.outcome === 'matched');
    if (!kept) continue;
    const dates = members.map((m) => (m.out.outcome === 'matched' ? m.out.filedOn : null));
    const undated = dates.filter((d) => !d).length;
    kept.keepsBlock = true;
    if (undated === 0) {
      const sorted = (dates as string[]).sort();
      const latest = sorted[sorted.length - 1]!;
      kept.out.filedOn = latest;
      kept.notes.push(`This row stands for the ${members.length} rows of the block in this sheet; all have a filed date, and the latest, ${formatIsoDay(latest)}, is used.`);
    } else {
      kept.out.filedOn = null;
      kept.notes.push(`This row stands for the ${members.length} rows of the block in this sheet; ${undated} of them have no filed date, so the block stays open.`);
    }
    for (const m of members) {
      if (m === kept || m.out.outcome !== 'matched') continue;
      setOutcome(m, 'duplicate', `Part of the block kept on ${where(kept)}.`);
      m.out.keptRow = { sheet: kept.row.sheet, rowNumber: kept.row.rowNumber };
    }
  }
}

/**
 * A filing that is still open is carried into the next month's sheet, so one filing can appear in
 * several sheets. One row is kept per period key: the first row with a filed date, or the first row
 * when none has one. Two different filed dates are a conflict, and no row is kept.
 */
function removeRepeats(work: Work[]): void {
  const groups = new Map<string, Work[]>();
  for (const w of work) {
    if (w.out.outcome !== 'matched' || !w.out.periodKey) continue;
    groups.set(w.out.periodKey, [...(groups.get(w.out.periodKey) ?? []), w]);
  }
  for (const members of groups.values()) {
    if (members.length < 2) continue;
    members.sort(byPosition);
    const dates = [...new Set(members.map((m) => m.out.filedOn).filter((d): d is string => !!d))].sort();
    if (dates.length >= 2) {
      const list = members.filter((m) => m.out.filedOn).map((m) => `${formatIsoDay(m.out.filedOn!)} (${where(m)})`);
      for (const m of members) {
        if (m.out.filedOn) setOutcome(m, 'conflict', `Rows give different filed dates for this filing: ${list.join(', ')}. Nothing is set until one is corrected.`);
        else setOutcome(m, 'duplicate', 'Rows for this filing disagree on the filed date; see the conflict rows.');
      }
      continue;
    }
    const kept = members.find((m) => m.out.filedOn) ?? members[0]!;
    for (const m of members) {
      if (m === kept) continue;
      const why = kept.out.filedOn ? `which carries the filed date` : 'where it first appears';
      setOutcome(m, 'duplicate', `The same filing as ${where(kept)}, ${why}.`);
      m.out.keptRow = { sheet: kept.row.sheet, rowNumber: kept.row.rowNumber };
    }
  }
}

/** Compares kept rows with the calendar: never overwrite a filing the app already has as filed. */
function compareWithCalendar(work: Work[], instances: Map<string, InstanceForMatch>): void {
  for (const w of work) {
    const key = w.out.periodKey;
    if (!key || w.out.outcome === 'before_start' || w.out.outcome === 'ignored' || w.out.outcome === 'unmapped') continue;
    const instance = instances.get(key);
    if (!instance) {
      if (w.out.outcome === 'matched' && w.out.obligationId) w.notes.push('The calendar has no row for this period yet.');
      continue;
    }
    w.out.instanceId = instance.id;
    if (w.out.outcome !== 'matched' || instance.status !== 'filed') continue;
    if (!w.out.filedOn) {
      setOutcome(w, 'already_filed', `Already filed in the app${instance.filedOn ? ` on ${formatIsoDay(instance.filedOn)}` : ''}.`);
    } else if (!instance.filedOn || instance.filedOn === w.out.filedOn) {
      setOutcome(w, 'already_filed', 'Already filed in the app with this date.');
    } else {
      setOutcome(
        w,
        'conflict',
        `The app has this filed on ${formatIsoDay(instance.filedOn)}, but the tracker says ${formatIsoDay(w.out.filedOn)}. Nothing is overwritten.`,
      );
    }
  }
}

function count(rows: readonly ResolvedTrackerRow[]): Partial<Record<ImportRowOutcome, number>> {
  const counts: Partial<Record<ImportRowOutcome, number>> = {};
  for (const r of rows) counts[r.outcome] = (counts[r.outcome] ?? 0) + 1;
  return counts;
}

/** Kept obligation rows that carry a filed date: the filings a publish would mark filed. */
const withDate = (rows: readonly ResolvedTrackerRow[]) => rows.filter((r) => r.outcome === 'matched' && r.filedOn && r.obligationId).length;

/** Counts per sheet and in all, and the (act, form) pairs that still need an alias. */
export function summarise(parsed: Pick<ParsedTracker, 'sheets'>, rows: readonly ResolvedTrackerRow[], trackFrom: string): TrackerSummary {
  const bySheet = new Map<string, ResolvedTrackerRow[]>();
  for (const r of rows) bySheet.set(r.sheet, [...(bySheet.get(r.sheet) ?? []), r]);
  const sheets = parsed.sheets.map((s) => {
    const own = bySheet.get(s.name) ?? [];
    return { sheet: s.name, period: s.period, status: s.status, rows: own.length, counts: count(own), withFiledDate: withDate(own) };
  });
  const unmapped = new Map<string, TrackerSummary['unmapped'][number]>();
  for (const r of rows) {
    if (r.outcome !== 'unmapped') continue;
    const keys = aliasKeysOf(r.act, r.form);
    const id = `${keys.actKey}|${keys.formKey}`;
    const entry = unmapped.get(id) ?? { ...keys, act: r.act, form: r.form, rows: 0 };
    entry.rows += 1;
    unmapped.set(id, entry);
  }
  return {
    trackFrom,
    sheets,
    totals: { ...count(rows), rows: rows.length, withFiledDate: withDate(rows) },
    unmapped: [...unmapped.values()].sort((a, b) => b.rows - a.rows || a.actKey.localeCompare(b.actKey)),
  };
}
