import { classifyFiling, type FilingOutcome, type ReportRow } from './filing-report';

/**
 * The Filing Status Report by frequency (owner, 11 Dec 2026: "the most important factor here is
 * monthly, quarterly and yearly"). The PDF opens with one card per frequency, then draws a grid
 * for each: a monthly filing is one row with twelve month cells (April to March), a quarterly
 * filing one row with four quarter cells, and yearly filings a plain list. The three groups are
 * the Filings page's own tabs: half-yearly sits with quarterly, one-time with yearly.
 *
 * Everything here is pure, so the PDF only lays out what this file decides.
 */

export type Cadence = 'monthly' | 'quarterly' | 'yearly';
export const CADENCES: readonly Cadence[] = ['monthly', 'quarterly', 'yearly'];
export const CADENCE_TITLE: Record<Cadence, string> = { monthly: 'Monthly', quarterly: 'Quarterly', yearly: 'Yearly' };

/** A cell or a row's outcome, plus "not yet due" for a slot whose period has no filing in the report. */
export type SlotOutcome = FilingOutcome | 'none';

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
export const FY_MONTHS = ['Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar'];
export const FY_QUARTERS = [
  { label: 'Q1', months: 'Apr–Jun' },
  { label: 'Q2', months: 'Jul–Sep' },
  { label: 'Q3', months: 'Oct–Dec' },
  { label: 'Q4', months: 'Jan–Mar' },
];

/** The Filings page's tab for a frequency word ("Monthly", "half-yearly", "One-time"). */
export function cadenceOf(frequency: string): Cadence {
  const f = frequency.trim().toLowerCase().replace(/[\s_]+/g, '-');
  if (f === 'monthly') return 'monthly';
  if (f === 'quarterly' || f === 'half-yearly') return 'quarterly';
  return 'yearly';
}

const isHalfYearly = (frequency: string) => frequency.trim().toLowerCase().replace(/[\s_]+/g, '-') === 'half-yearly';

/** A calendar month as a month count (year × 12 + month index), so months compare and subtract. */
type MonthNo = number;
const monthNo = (year: number, month0: number): MonthNo => year * 12 + month0;
const isoMonth = (iso: string): MonthNo => monthNo(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1);
/** The April that starts the financial year holding month `m`. */
const fyStartOf = (m: MonthNo): number => Math.floor((m - 3) / 12);

/** The months a period label names, in order, with their year: "Jul–Sep 2026" gives Jul 2026 and Sep 2026. */
function monthsInLabel(label: string | null): MonthNo[] {
  if (!label) return [];
  const words = label.toLowerCase().match(/[a-z]+|\d+/g) ?? [];
  const named: number[] = [];
  let year: number | null = null;
  for (const w of words) {
    const i = MONTHS.indexOf(w.slice(0, 3));
    if (i >= 0 && /^[a-z]+$/.test(w)) named.push(i);
    else if (/^\d{4}$/.test(w)) year = Number(w);
    else if (/^\d{2}$/.test(w) && named.length) year = 2000 + Number(w);
  }
  if (!named.length || year === null) return [];
  // The year written belongs to the last month; an earlier month that is larger crossed a year end ("Nov–Jan 2027").
  const last = named[named.length - 1]!;
  return named.map((m) => monthNo(m > last ? year! - 1 : year!, m));
}

/**
 * The month a filing reports on. From its period label when it names one; otherwise the month
 * before the due date, which is how every monthly return is due (GSTR-3B for October on 20 November).
 */
export function periodMonth(row: Pick<ReportRow, 'period' | 'dueDate'>): MonthNo {
  const named = monthsInLabel(row.period);
  if (named.length) return named[0]!;
  return isoMonth(row.dueDate) - 1;
}

/**
 * The last month of the quarter (or half year) a filing reports on. From its period label when it
 * names months; otherwise the most recent quarter end before the due date (TDS for Jan–Mar is due
 * on 31 May, so May gives March).
 */
export function periodEndMonth(row: Pick<ReportRow, 'period' | 'dueDate'>): MonthNo {
  const named = monthsInLabel(row.period);
  if (named.length) return named[named.length - 1]!;
  const due = isoMonth(row.dueDate);
  // Quarter ends are March, June, September and December (month index 2, 5, 8, 11).
  let m = due - 1;
  while (((m % 12) + 12) % 12 % 3 !== 2) m -= 1;
  return m;
}

/** The FY start year a label like "FY 2026-27", "FY 26-27" or "2026-27" names, else null. */
export function fyStartFromLabel(label: string | undefined): number | null {
  const m = /(\d{2,4})\s*[-–]\s*(\d{2,4})/.exec(label ?? '');
  if (!m) return null;
  const y = Number(m[1]);
  return y < 100 ? 2000 + y : y;
}

/** Days between two ISO dates (b − a). */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10)) - Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10))) / 86_400_000);
}

export type Counts = Record<FilingOutcome, number> & { total: number };
const emptyCounts = (): Counts => ({ total: 0, 'on-time': 0, late: 0, pending: 0, overdue: 0 });

export function countOutcomes(rows: readonly ReportRow[], today: string): Counts {
  const c = emptyCounts();
  for (const r of rows) {
    c.total += 1;
    c[classifyFiling(r.dueDate, r.filedOn, today)] += 1;
  }
  return c;
}

/** On time as a share of the filings already due (filed, or past their due date). Null when none is due yet. */
export function onTimeShare(c: Counts): number | null {
  const due = c['on-time'] + c.late + c.overdue;
  return due ? c['on-time'] / due : null;
}

/** One cell of a grid: the filing in that month or quarter, if the report has one. */
export type GridCell = {
  outcome: SlotOutcome;
  row: ReportRow | null;
  /** Days filed after the due date, or days past due while not filed. */
  daysLate: number;
  /** A half-yearly filing in the quarterly grid: "H1" or "H2". */
  half?: 'H1' | 'H2';
};

export type GridRow = { client: string; filing: string; area: string; cells: GridCell[]; counts: Counts };

const keyOf = (r: ReportRow) => `${r.client}\u0000${r.filing}`;

function cellOf(row: ReportRow, today: string, half?: 'H1' | 'H2'): GridCell {
  const outcome = classifyFiling(row.dueDate, row.filedOn, today);
  const daysLate = outcome === 'late' ? daysBetween(row.dueDate, row.filedOn!) : outcome === 'overdue' ? daysBetween(row.dueDate, today) : 0;
  return { outcome, row, daysLate, half };
}

const byClientFiling = (a: GridRow, b: GridRow) => a.client.localeCompare(b.client) || a.area.localeCompare(b.area) || a.filing.localeCompare(b.filing);

/**
 * The rows of one grid: a row per client and filing, with `slots` cells. A filing whose period
 * falls outside the financial year is left out of the grid and returned in `outside`.
 */
function buildGrid(rows: readonly ReportRow[], fyStart: number, today: string, slots: number, slotOf: (r: ReportRow) => { fy: number; slot: number; half?: 'H1' | 'H2' }) {
  const byKey = new Map<string, GridRow>();
  const outside: ReportRow[] = [];
  for (const r of rows) {
    const at = slotOf(r);
    if (at.fy !== fyStart) {
      outside.push(r);
      continue;
    }
    const key = keyOf(r);
    let g = byKey.get(key);
    if (!g) {
      g = { client: r.client, filing: r.filing, area: r.area, cells: Array.from({ length: slots }, () => ({ outcome: 'none' as const, row: null, daysLate: 0 })), counts: emptyCounts() };
      byKey.set(key, g);
    }
    g.cells[at.slot] = cellOf(r, today, at.half);
    g.counts.total += 1;
    g.counts[classifyFiling(r.dueDate, r.filedOn, today)] += 1;
  }
  return { rows: [...byKey.values()].sort(byClientFiling), outside };
}

export function monthlyGrid(rows: readonly ReportRow[], fyStart: number, today: string) {
  return buildGrid(rows, fyStart, today, 12, (r) => {
    const m = periodMonth(r);
    return { fy: fyStartOf(m), slot: m - monthNo(fyStartOf(m), 3) };
  });
}

export function quarterlyGrid(rows: readonly ReportRow[], fyStart: number, today: string) {
  return buildGrid(rows, fyStart, today, 4, (r) => {
    const m = periodEndMonth(r);
    const slot = Math.floor((m - monthNo(fyStartOf(m), 3)) / 3);
    return { fy: fyStartOf(m), slot, half: isHalfYearly(r.frequency) ? (slot < 2 ? 'H1' : 'H2') : undefined };
  });
}

/** The FY the report is about: the label's, else the FY holding most of the rows' due dates, else today's. */
export function reportFyStart(rows: readonly ReportRow[], fyLabel: string | undefined, today: string): number {
  const named = fyStartFromLabel(fyLabel);
  if (named !== null) return named;
  const tally = new Map<number, number>();
  for (const r of rows) {
    const fy = fyStartOf(isoMonth(r.dueDate));
    tally.set(fy, (tally.get(fy) ?? 0) + 1);
  }
  let best = fyStartOf(isoMonth(today));
  let most = 0;
  for (const [fy, n] of tally) if (n > most) [best, most] = [fy, n];
  return best;
}

/** The month column that holds today, or -1 when today is outside the FY. */
export function currentMonthSlot(fyStart: number, today: string): number {
  const slot = isoMonth(today) - monthNo(fyStart, 3);
  return slot >= 0 && slot < 12 ? slot : -1;
}

/** The next due date among unfiled rows on or after today, with the filing that is due most often on it. */
export function nextDue(rows: readonly ReportRow[], today: string): { date: string; filing: string; clients: number } | null {
  const open = rows.filter((r) => !r.filedOn && r.dueDate >= today).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const first = open[0];
  if (!first) return null;
  const same = open.filter((r) => r.dueDate === first.dueDate);
  const byFiling = new Map<string, Set<string>>();
  for (const r of same) byFiling.set(r.filing, (byFiling.get(r.filing) ?? new Set()).add(r.client));
  const [filing, clients] = [...byFiling.entries()].sort((a, b) => b[1].size - a[1].size || a[0].localeCompare(b[0]))[0]!;
  return { date: first.dueDate, filing, clients: clients.size };
}

export type AttentionRow = { row: ReportRow; cadence: Cadence; kind: 'overdue' | 'soon'; days: number };

/** Overdue filings (most days late first), then unfiled filings due within `window` days (soonest first). */
export function needsAttention(rows: readonly ReportRow[], today: string, window = 14): AttentionRow[] {
  const overdue: AttentionRow[] = [];
  const soon: AttentionRow[] = [];
  for (const r of rows) {
    if (r.filedOn) continue;
    const days = daysBetween(today, r.dueDate);
    if (days < 0) overdue.push({ row: r, cadence: cadenceOf(r.frequency), kind: 'overdue', days: -days });
    else if (days <= window) soon.push({ row: r, cadence: cadenceOf(r.frequency), kind: 'soon', days });
  }
  overdue.sort((a, b) => b.days - a.days || a.row.client.localeCompare(b.row.client));
  soon.sort((a, b) => a.days - b.days || a.row.client.localeCompare(b.row.client));
  return [...overdue, ...soon];
}

/* ------------------------------------------------------------------------------------------ */
/* Words shared by the PDF and the Excel                                                       */
/* ------------------------------------------------------------------------------------------ */

const MONTH_WORDS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "28 Jul" from an ISO date. */
export const shortDate = (iso: string): string => `${iso.slice(8, 10)} ${MONTH_WORDS[Number(iso.slice(5, 7)) - 1]}`;

export const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;

export const pctText = (share: number | null): string => (share === null ? '–' : `${Math.round(share * 100)}%`);

/** The status word of an outcome, as the yearly list and the Excel write it. */
export const OUTCOME_STATUS: Record<FilingOutcome, string> = { 'on-time': 'Filed', late: 'Filed late', pending: 'Pending', overdue: 'Overdue' };

/** "9 days late", "in 20 days", or empty for a filing made on time. */
export function daysText(row: Pick<ReportRow, 'dueDate' | 'filedOn'>, today: string): string {
  const o = classifyFiling(row.dueDate, row.filedOn, today);
  const gap = daysBetween(row.dueDate, row.filedOn ?? today);
  if (o === 'late' || o === 'overdue') return `${plural(gap, 'day')} late`;
  if (o === 'pending') return gap === 0 ? 'Today' : `in ${plural(-gap, 'day')}`;
  return '';
}

/** A quarterly cell in words: "Filed 28 Jul", "H1 · Filed 07 Nov · 7d late", "Due 31 Jan". Empty when the quarter has no filing. */
export function quarterCellText(cell: GridCell): string {
  const r = cell.row;
  if (!r) return '';
  const half = cell.half ? `${cell.half} · ` : '';
  if (cell.outcome === 'on-time') return `${half}Filed ${shortDate(r.filedOn!)}`;
  if (cell.outcome === 'late') return `${half}Filed ${shortDate(r.filedOn!)} · ${cell.daysLate}d late`;
  if (cell.outcome === 'overdue') return `${half}Due ${shortDate(r.dueDate)} · ${cell.daysLate}d late`;
  return `${half}Due ${shortDate(r.dueDate)}`;
}

/** A monthly cell in words, for the Excel: "On time", "Late 3d", "Overdue 21d", "Pending". */
export function monthCellText(cell: GridCell): string {
  if (cell.outcome === 'none') return '';
  if (cell.outcome === 'on-time') return 'On time';
  if (cell.outcome === 'late') return `Late ${cell.daysLate}d`;
  if (cell.outcome === 'overdue') return `Overdue ${cell.daysLate}d`;
  return 'Pending';
}

/* ------------------------------------------------------------------------------------------ */
/* The whole model                                                                             */
/* ------------------------------------------------------------------------------------------ */

export type CadenceReport = {
  fyStart: number;
  fyLabel: string;
  /** One client in the report: the grids and lists leave the client column out. */
  oneClient: boolean;
  rows: Record<Cadence, ReportRow[]>;
  counts: Record<Cadence, Counts>;
  monthly: GridRow[];
  quarterly: GridRow[];
  /** Monthly and quarterly filings for a period outside the report's FY. */
  outside: ReportRow[];
  attention: AttentionRow[];
  /** The month and quarter column that hold today, or -1. */
  nowMonth: number;
  nowQuarter: number;
};

/** Everything the PDF and the Excel draw, worked out once. */
export function buildCadenceReport(rows: readonly ReportRow[], fyLabel: string | undefined, today: string): CadenceReport {
  const fyStart = reportFyStart(rows, fyLabel, today);
  const by: Record<Cadence, ReportRow[]> = { monthly: [], quarterly: [], yearly: [] };
  for (const r of rows) by[cadenceOf(r.frequency)].push(r);
  const monthly = monthlyGrid(by.monthly, fyStart, today);
  const quarterly = quarterlyGrid(by.quarterly, fyStart, today);
  const nowMonth = currentMonthSlot(fyStart, today);
  return {
    fyStart,
    fyLabel: fyLabel ?? `FY ${fyStart}-${String((fyStart + 1) % 100).padStart(2, '0')}`,
    oneClient: new Set(rows.map((r) => r.client)).size <= 1,
    rows: by,
    counts: { monthly: countOutcomes(by.monthly, today), quarterly: countOutcomes(by.quarterly, today), yearly: countOutcomes(by.yearly, today) },
    monthly: monthly.rows,
    quarterly: quarterly.rows,
    outside: [...monthly.outside, ...quarterly.outside],
    attention: needsAttention(rows, today),
    nowMonth,
    nowQuarter: nowMonth < 0 ? -1 : Math.floor(nowMonth / 3),
  };
}

/** The sort the yearly list uses: by client, then due date, then filing. */
export const byClientDue = (a: ReportRow, b: ReportRow): number => a.client.localeCompare(b.client) || a.dueDate.localeCompare(b.dueDate) || a.filing.localeCompare(b.filing);

/** A row's outcome from its dates. */
export const classifyOutcome = (row: Pick<ReportRow, 'dueDate' | 'filedOn'>, today: string): FilingOutcome => classifyFiling(row.dueDate, row.filedOn, today);
