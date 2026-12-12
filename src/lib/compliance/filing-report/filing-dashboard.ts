import { DUE_SOON_DAYS } from '@/lib/compliance/filings';
import { cadenceOf, daysBetween, periodEndMonth, periodMonth, reportFyStart, shortDate, type Cadence } from './cadence';
import type { ReportRow } from './filing-report';

/**
 * The Filings dashboard, as one model for the screen and the PDF (owner, 12 Dec 2026: "the screen
 * and the report should be the same, like Profitability"). The Dashboard tab of the Filings page
 * draws it, and page 1 of the Filing Status Report PDF draws the same numbers in the same order:
 * five KPI tiles, one panel each for Monthly, Quarterly and Annual Compliances, and the Needs
 * attention strip. Pages 2 to 4 of the PDF list every filing of each panel by period.
 *
 * Pure: no React, no database. The status words and colours are the app's own four (Filed, Due
 * soon, Overdue, Upcoming), so the panels read like the rest of the Filings page.
 */

export type DashStatus = 'filed' | 'due-soon' | 'overdue' | 'upcoming';
export const DASH_STATUSES: readonly DashStatus[] = ['filed', 'due-soon', 'overdue', 'upcoming'];
export const DASH_WORD: Record<DashStatus, string> = { filed: 'Filed', 'due-soon': 'Due soon', overdue: 'Overdue', upcoming: 'Upcoming' };

/** The app's status colours in hex, for the PDF (the screen uses the matching Tailwind tokens). */
export const DASH_HEX: Record<DashStatus, { mid: string; soft: string; text: string }> = {
  filed: { mid: '#18A349', soft: '#DFF5E7', text: '#0C7A43' },
  'due-soon': { mid: '#F59E0A', soft: '#FFF0D9', text: '#9A4D00' },
  overdue: { mid: '#E11D47', soft: '#FFE6E9', text: '#C01830' },
  upcoming: { mid: '#94A3B8', soft: '#EDF0F5', text: '#4E5D73' },
};

/** The Profitability look (SbcStyle), in hex for the PDF. */
export const SBC_HEX = { navy: '#0B2A5B', orange: '#F58220', total: '#FDE7CF', group: '#FFF4E8', green: '#138A3E' } as const;

export const SECTION_TITLE: Record<Cadence, string> = {
  monthly: 'Monthly Compliances',
  quarterly: 'Quarterly Compliances',
  yearly: 'Annual Compliances',
};
const SECTION_NOUN: Record<Cadence, string> = { monthly: 'monthly', quarterly: 'quarterly', yearly: 'annual' };

/** The four views of a panel's chart. */
export type PanelView = 'status' | 'on-time' | 'area';
export const PANEL_VIEWS: ReadonlyArray<{ key: PanelView; label: string }> = [
  { key: 'status', label: 'Status' },
  { key: 'on-time', label: 'On time vs late' },
  { key: 'area', label: 'By area' },
];

/** The days counted by the "Due in 7 days" tile and the Needs attention strip. */
export const WEEK_DAYS = 7;
/** Rows a panel's table shows; the rest are in the list and in the PDF's later pages. */
export const PANEL_ROWS = 6;

const MONTH_WORDS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthWord = (m: number) => `${MONTH_WORDS[((m % 12) + 12) % 12]} ${Math.floor(m / 12)}`;
const isoMonth = (iso: string) => Number(iso.slice(0, 4)) * 12 + Number(iso.slice(5, 7)) - 1;
const pad = (n: number) => String(n).padStart(2, '0');
/** The last day of the month that holds `iso`. */
function monthEnd(iso: string): string {
  const y = Number(iso.slice(0, 4));
  const m = Number(iso.slice(5, 7));
  return `${y}-${pad(m)}-${pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}`;
}
const addDays = (iso: string, days: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** The status of a filing on `today`: filed when it has a filed date, else by the days to its due date. */
export function dashStatus(row: Pick<ReportRow, 'dueDate' | 'filedOn'>, today: string): DashStatus {
  if (row.filedOn) return 'filed';
  const days = daysBetween(today, row.dueDate.slice(0, 10));
  if (days < 0) return 'overdue';
  return days <= DUE_SOON_DAYS ? 'due-soon' : 'upcoming';
}

const WORST: Record<DashStatus, number> = { overdue: 0, 'due-soon': 1, upcoming: 2, filed: 3 };

/** Days after the due date that a filing was made (negative: early), or days past due while not filed. */
export function daysLate(row: Pick<ReportRow, 'dueDate' | 'filedOn'>, today: string): number {
  return daysBetween(row.dueDate.slice(0, 10), (row.filedOn ?? today).slice(0, 10));
}

export type DaysWord = { text: string; tone: 'positive' | 'danger' | 'muted' };
const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;

/** The Days column: "3 days early", "On due date", "4 days late", "in 5 days", "Due today". */
export function daysWord(row: Pick<ReportRow, 'dueDate' | 'filedOn'>, today: string): DaysWord {
  const gap = daysLate(row, today);
  if (row.filedOn) {
    if (gap > 0) return { text: `${days(gap)} late`, tone: 'danger' };
    return { text: gap === 0 ? 'On due date' : `${days(-gap)} early`, tone: 'positive' };
  }
  if (gap > 0) return { text: `${days(gap)} late`, tone: 'danger' };
  return { text: gap === 0 ? 'Due today' : `in ${days(-gap)}`, tone: 'muted' };
}

/* ------------------------------------------------------------------------------------------ */
/* Types                                                                                       */
/* ------------------------------------------------------------------------------------------ */

export type DashKpis = {
  dueThisMonth: number;
  /** "Dec 2026". */
  monthLabel: string;
  filed: number;
  total: number;
  dueIn7: number;
  /** "19 Dec 2026": the last day the "Due in 7 days" tile counts. */
  weekEnd: string;
  overdue: number;
  /** Filings due so far that were filed on or before the due date. */
  onTime: number;
  /** Filings with a due date on or before today. */
  dueSoFar: number;
  /** onTime ÷ dueSoFar as a whole percent, or null when nothing is due yet. */
  onTimePct: number | null;
};

/** One line of a panel's "Latest period" table. More than one client: one line per filing, with "n of m filed". */
export type LatestRow = {
  key: string;
  filing: string;
  period: string;
  client: string | null;
  dueDate: string;
  filedOn: string | null;
  /** Days late of a single filing filed after its due date; 0 otherwise. */
  lateBy: number;
  status: DashStatus;
  count: number;
  filedCount: number;
};

export type MonthBar = { key: string; label: string; onTime: number; late: number };
export type AreaBar = { area: string; filed: number; due: number };

export type DetailRow = {
  key: string;
  client: string;
  filing: string;
  area: string;
  period: string;
  dueDate: string;
  filedOn: string | null;
  status: DashStatus;
  days: DaysWord;
};
/** A period of a section's full table: "Apr 2026", "Q1 · Apr–Jun 2026", or one group with no label for annual filings. */
export type DetailGroup = { key: string; label: string; rows: DetailRow[] };

export type Section = {
  cadence: Cadence;
  title: string;
  /** "monthly", "quarterly", "annual". */
  noun: string;
  total: number;
  counts: Record<DashStatus, number>;
  latestLabel: string;
  latest: LatestRow[];
  /** Table lines left out of the panel. */
  latestMore: number;
  latestFiled: number;
  latestOpen: number;
  onTime: MonthBar[];
  areas: AreaBar[];
  groups: DetailGroup[];
  /** Periods after the latest one, left out of the full table because nothing in them is due yet. */
  laterRows: number;
};

export type AttentionItem = { key: string; filing: string; client: string; period: string; dueDate: string; days: number };

export type FilingDashboard = {
  today: string;
  fyStart: number;
  fyLabel: string;
  oneClient: boolean;
  clientLine: string;
  kpis: DashKpis;
  sections: Record<Cadence, Section>;
  attention: { overdue: AttentionItem[]; dueIn7: AttentionItem[]; filedLate: AttentionItem[] };
};

export const SECTION_ORDER: readonly Cadence[] = ['monthly', 'quarterly', 'yearly'];

/* ------------------------------------------------------------------------------------------ */
/* Building                                                                                    */
/* ------------------------------------------------------------------------------------------ */

const emptyCounts = (): Record<DashStatus, number> => ({ filed: 0, 'due-soon': 0, overdue: 0, upcoming: 0 });
const byDue = (a: ReportRow, b: ReportRow) => a.dueDate.localeCompare(b.dueDate) || a.client.localeCompare(b.client) || a.filing.localeCompare(b.filing);
const rowKey = (r: ReportRow, i: number) => `${r.client}|${r.filing}|${r.period ?? ''}|${r.dueDate}|${i}`;

/** "Q2 · Jul–Sep 2026" from the last month of a quarter. */
function quarterLabel(end: number): string {
  const fyIndex = (((end % 12) - 3 + 12) % 12) + 1;
  const q = Math.ceil(fyIndex / 3);
  const first = MONTH_WORDS[(((end - 2) % 12) + 12) % 12];
  return `Q${q} · ${first}–${monthWord(end)}`;
}

/** The period key of a row in its section: its month, its quarter's last month, or its due date for annual filings. */
function periodKey(cadence: Cadence, r: ReportRow): number {
  if (cadence === 'monthly') return periodMonth(r);
  if (cadence === 'quarterly') return periodEndMonth(r);
  return isoMonth(r.dueDate);
}

function periodText(cadence: Cadence, r: ReportRow): string {
  if (r.period) return r.period;
  if (cadence === 'monthly') return monthWord(periodMonth(r));
  if (cadence === 'quarterly') return quarterLabel(periodEndMonth(r)).replace(/^Q\d · /, '');
  return '';
}

/** One line per filing and period; with one client this is one line per row. */
function latestLines(cadence: Cadence, rows: readonly ReportRow[], today: string, oneClient: boolean): LatestRow[] {
  const groups = new Map<string, ReportRow[]>();
  for (const r of rows) {
    const k = `${r.filing}|${periodText(cadence, r)}`;
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  const lines: LatestRow[] = [];
  for (const [key, list] of groups) {
    const first = list[0]!;
    const filedCount = list.filter((r) => r.filedOn).length;
    const status = list.map((r) => dashStatus(r, today)).sort((a, b) => WORST[a] - WORST[b])[0]!;
    const open = list.filter((r) => !r.filedOn).sort(byDue);
    const single = list.length === 1;
    lines.push({
      key,
      filing: first.filing,
      period: periodText(cadence, first),
      client: single && !oneClient ? first.client : null,
      dueDate: (open[0] ?? [...list].sort(byDue)[0]!).dueDate,
      filedOn: single ? first.filedOn : null,
      lateBy: single && first.filedOn ? Math.max(0, daysLate(first, today)) : 0,
      status,
      count: list.length,
      filedCount,
    });
  }
  return lines.sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.filing.localeCompare(b.filing));
}

/** The rows of the latest period: the last one with a filing due by the end of this month. */
function latestRows(cadence: Cadence, rows: readonly ReportRow[], today: string): { label: string; rows: ReportRow[]; key: number | null } {
  if (!rows.length) return { label: 'Latest period', rows: [], key: null };
  const end = monthEnd(today);
  const dueBy = rows.filter((r) => r.dueDate.slice(0, 10) <= end);
  if (cadence === 'yearly') {
    const pick = (dueBy.length ? [...dueBy].sort((a, b) => b.dueDate.localeCompare(a.dueDate)) : [...rows].sort(byDue)).slice(0, PANEL_ROWS);
    return { label: 'Latest due', rows: pick.sort(byDue), key: null };
  }
  const keys = (dueBy.length ? dueBy : rows).map((r) => periodKey(cadence, r));
  const key = dueBy.length ? Math.max(...keys) : Math.min(...keys);
  const label = cadence === 'monthly' ? monthWord(key) : quarterLabel(key);
  return { label: `Latest period · ${label}`, rows: rows.filter((r) => periodKey(cadence, r) === key).sort(byDue), key };
}

/** Filed filings by the month they were due, the last six months up to this one. */
function onTimeBars(rows: readonly ReportRow[], today: string): MonthBar[] {
  const now = isoMonth(today);
  const bars: MonthBar[] = [];
  for (let m = now - 5; m <= now; m += 1) bars.push({ key: String(m), label: MONTH_WORDS[((m % 12) + 12) % 12]!, onTime: 0, late: 0 });
  for (const r of rows) {
    if (!r.filedOn) continue;
    const bar = bars[isoMonth(r.dueDate) - (now - 5)];
    if (!bar) continue;
    if (r.filedOn.slice(0, 10) <= r.dueDate.slice(0, 10)) bar.onTime += 1;
    else bar.late += 1;
  }
  return bars;
}

/** Per area: filings filed against filings due so far. */
function areaBars(rows: readonly ReportRow[], today: string): AreaBar[] {
  const map = new Map<string, AreaBar>();
  for (const r of rows) {
    if (r.dueDate.slice(0, 10) > today) continue;
    const a = map.get(r.area) ?? { area: r.area || 'Other', filed: 0, due: 0 };
    a.due += 1;
    if (r.filedOn) a.filed += 1;
    map.set(r.area, a);
  }
  return [...map.values()].sort((a, b) => b.due - a.due || a.area.localeCompare(b.area));
}

function detailGroups(cadence: Cadence, rows: readonly ReportRow[], today: string, upTo: number | null): { groups: DetailGroup[]; later: number } {
  const toDetail = (r: ReportRow, i: number): DetailRow => ({
    key: rowKey(r, i),
    client: r.client,
    filing: r.filing,
    area: r.area,
    period: periodText(cadence, r),
    dueDate: r.dueDate,
    filedOn: r.filedOn,
    status: dashStatus(r, today),
    days: daysWord(r, today),
  });
  if (cadence === 'yearly') return { groups: rows.length ? [{ key: 'all', label: '', rows: [...rows].sort(byDue).map(toDetail) }] : [], later: 0 };
  const map = new Map<number, ReportRow[]>();
  let later = 0;
  for (const r of rows) {
    const k = periodKey(cadence, r);
    if (upTo !== null && k > upTo) {
      later += 1;
      continue;
    }
    map.set(k, [...(map.get(k) ?? []), r]);
  }
  const groups = [...map.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([k, list]) => ({ key: String(k), label: cadence === 'monthly' ? monthWord(k) : quarterLabel(k), rows: list.sort(byDue).map(toDetail) }));
  return { groups, later };
}

function buildSection(cadence: Cadence, rows: readonly ReportRow[], today: string, oneClient: boolean): Section {
  const counts = emptyCounts();
  for (const r of rows) counts[dashStatus(r, today)] += 1;
  const latest = latestRows(cadence, rows, today);
  const lines = latestLines(cadence, latest.rows, today, oneClient);
  const detail = detailGroups(cadence, rows, today, latest.key);
  return {
    cadence,
    title: SECTION_TITLE[cadence],
    noun: SECTION_NOUN[cadence],
    total: rows.length,
    counts,
    latestLabel: latest.label,
    latest: lines.slice(0, PANEL_ROWS),
    latestMore: Math.max(0, lines.length - PANEL_ROWS),
    latestFiled: latest.rows.filter((r) => r.filedOn).length,
    latestOpen: latest.rows.filter((r) => !r.filedOn).length,
    onTime: onTimeBars(rows, today),
    areas: areaBars(rows, today),
    groups: detail.groups,
    laterRows: detail.later,
  };
}

const item = (cadence: Cadence, r: ReportRow, i: number, days: number): AttentionItem => ({
  key: rowKey(r, i),
  filing: r.filing,
  client: r.client,
  period: periodText(cadence, r),
  dueDate: r.dueDate,
  days,
});

const fullDate = (iso: string) => `${shortDate(iso)} ${iso.slice(0, 4)}`;

/** Everything the Dashboard tab and page 1 of the PDF draw, worked out once. */
export function buildFilingDashboard(rows: readonly ReportRow[], fyLabel: string | undefined, today: string): FilingDashboard {
  const fyStart = reportFyStart(rows, fyLabel, today);
  const clients = new Set(rows.map((r) => r.client).filter(Boolean));
  const oneClient = clients.size <= 1;
  const by: Record<Cadence, ReportRow[]> = { monthly: [], quarterly: [], yearly: [] };
  for (const r of rows) by[cadenceOf(r.frequency)].push(r);

  const thisMonth = today.slice(0, 7);
  const weekEnd = addDays(today, WEEK_DAYS);
  let dueThisMonth = 0;
  let filed = 0;
  let dueIn7 = 0;
  let overdue = 0;
  let onTime = 0;
  let dueSoFar = 0;
  const attention: FilingDashboard['attention'] = { overdue: [], dueIn7: [], filedLate: [] };
  rows.forEach((r, i) => {
    const due = r.dueDate.slice(0, 10);
    const cadence = cadenceOf(r.frequency);
    if (due.slice(0, 7) === thisMonth) dueThisMonth += 1;
    if (r.filedOn) filed += 1;
    if (due <= today) {
      dueSoFar += 1;
      if (r.filedOn && r.filedOn.slice(0, 10) <= due) onTime += 1;
    }
    const gap = daysLate(r, today);
    if (!r.filedOn && due < today) {
      overdue += 1;
      attention.overdue.push(item(cadence, r, i, gap));
    } else if (!r.filedOn && due <= weekEnd) {
      dueIn7 += 1;
      attention.dueIn7.push(item(cadence, r, i, -gap));
    } else if (r.filedOn && gap > 0) attention.filedLate.push(item(cadence, r, i, gap));
  });
  attention.overdue.sort((a, b) => b.days - a.days || a.client.localeCompare(b.client));
  attention.dueIn7.sort((a, b) => a.days - b.days || a.client.localeCompare(b.client));
  attention.filedLate.sort((a, b) => b.dueDate.localeCompare(a.dueDate) || a.client.localeCompare(b.client));

  return {
    today,
    fyStart,
    fyLabel: fyLabel ?? `FY ${fyStart}-${String((fyStart + 1) % 100).padStart(2, '0')}`,
    oneClient,
    clientLine: clients.size === 1 ? [...clients][0]! : clients.size === 0 ? 'All clients' : `${clients.size} clients`,
    kpis: {
      dueThisMonth,
      monthLabel: monthWord(isoMonth(today)),
      filed,
      total: rows.length,
      dueIn7,
      weekEnd: fullDate(weekEnd),
      overdue,
      onTime,
      dueSoFar,
      onTimePct: dueSoFar ? Math.round((onTime / dueSoFar) * 100) : null,
    },
    sections: {
      monthly: buildSection('monthly', by.monthly, today, oneClient),
      quarterly: buildSection('quarterly', by.quarterly, today, oneClient),
      yearly: buildSection('yearly', by.yearly, today, oneClient),
    },
    attention,
  };
}

/* ------------------------------------------------------------------------------------------ */
/* Words the screen and the PDF share                                                          */
/* ------------------------------------------------------------------------------------------ */

export type KpiTileWords = { key: string; label: string; value: string; sub: string; tone?: 'positive' | 'danger'; arrow?: 'up' | 'down' };

/** The five KPI tiles, in order, as words. */
export function kpiTiles(k: DashKpis): KpiTileWords[] {
  return [
    { key: 'month', label: 'Due this month', value: String(k.dueThisMonth), sub: k.monthLabel },
    { key: 'filed', label: 'Filed', value: String(k.filed), sub: k.total ? `${Math.round((k.filed / k.total) * 100)}% of ${k.total} this FY` : 'No filings this FY' },
    { key: 'week', label: `Due in ${WEEK_DAYS} days`, value: String(k.dueIn7), sub: `By ${k.weekEnd}` },
    k.overdue
      ? { key: 'late', label: 'Overdue', value: String(k.overdue), sub: 'Needs action now', tone: 'danger', arrow: 'down' }
      : { key: 'late', label: 'Overdue', value: '0', sub: 'Nothing overdue' },
    k.onTimePct === null
      ? { key: 'ontime', label: 'On time', value: '–', sub: 'Nothing due yet' }
      : { key: 'ontime', label: 'On time', value: `${k.onTimePct}%`, sub: `${k.onTime} of ${k.dueSoFar} filings due`, tone: 'positive', arrow: 'up' },
  ];
}

/** A whole percent of `n` in `total`. */
export const pct = (n: number, total: number): number => (total ? Math.round((n / total) * 100) : 0);

/** "11 Dec" for a date. */
export const dayMonth = shortDate;

/** The "Filed on" cell of a latest-period line: a date, "n of m filed", "Not filed" or a dash. */
export function filedOnText(line: LatestRow): { text: string; late?: string; tone: 'ink' | 'danger' | 'muted' } {
  if (line.count > 1) return { text: `${line.filedCount} of ${line.count} filed`, tone: line.status === 'overdue' ? 'danger' : 'ink' };
  if (line.filedOn) return { text: shortDate(line.filedOn), late: line.lateBy ? `${line.lateBy}d late` : undefined, tone: 'ink' };
  return line.status === 'overdue' ? { text: 'Not filed', tone: 'danger' } : { text: '—', tone: 'muted' };
}

/** "Pie counts all 72 monthly filings in FY 2026-27." */
export const pieNote = (s: Section, fyLabel: string): string =>
  `Pie counts all ${s.total} ${s.noun} ${s.total === 1 ? 'filing' : 'filings'} in ${fyLabel}.${s.latestMore ? ` ${s.latestMore} more ${s.latestMore === 1 ? 'line' : 'lines'} of this period are in the list.` : ''}`;

/** An attention line: "GSTR-1 · Nov 2026 · due 11 Dec · 1 day late", with the client first when there are many. */
export function attentionLine(it: AttentionItem, kind: 'overdue' | 'soon' | 'late', oneClient: boolean): string {
  const who = oneClient ? '' : `${it.client} · `;
  const when = kind === 'overdue' ? `${days(it.days)} late` : kind === 'soon' ? (it.days === 0 ? 'due today' : `in ${days(it.days)}`) : `${it.days}d late`;
  return `${who}${it.filing}${it.period ? ` · ${it.period}` : ''} · due ${shortDate(it.dueDate)} · ${when}`;
}

