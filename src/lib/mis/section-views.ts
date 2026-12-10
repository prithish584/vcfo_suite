import { partyKey } from './clients';
import { monthLabel } from './format';
import type { ClientRow, MisSnapshot, OrgPnl } from './model';
import { clientRows, hasClientRevenue, orgPnl, orgSteps, type ChartItem, type ProfitStep } from './sections';
import { chartKindFor, SECTION_TITLES, viewLabel, visibleViewOptions, type MisChartKind, type MisCharts, type ClientView, type LineView, type MisSectionKey, type MisViews, type OrgView } from './views';
import type { MisYtd } from './ytd';
import { BAND_LABELS, bandMembersLine, bandOf, bandRule, MARGIN_RANGES, marginRangeOf, type Band, type BandRule, type RankedBand } from './bands';

/**
 * MIS — what each of the twelve section views draws (owner, 2 Dec 2026, the seniors' reference):
 * one chart and the table under it, with this month and the year to date. The dashboard, the
 * Expand page, the Excel report and the PDF all render this one model, so they always agree. Pure.
 *
 * A view changes the chart and the table, never the figures: every number comes from the snapshot,
 * and every table's rows add up to its total exactly. Where part of a total belongs to no client or
 * no service line, the table says so in its own row rather than leaving a gap.
 *
 * Client EBITDA is the client's revenue less its staff cost from the entomo split (owner's option B,
 * 2 Dec 2026). Other direct costs and overheads are not spread over clients; they sit in one
 * "Costs and overheads not charged to clients" row, so the column adds up to the firm's EBITDA.
 * The owner may change this rule later; it lives in `clientEbitdaTable` alone.
 *
 * The dashboard shows a short table (`compactTable`, `compactCols`); the columns it keeps per view:
 * - Organisation: P&L composition, Profit contribution (3 columns) and Monthly vs YTD (4) keep all;
 *   Cost structure keeps Cost head, this month and YTD (Type and % of revenue drop).
 * - Client: Cost keeps Client, staff cost this month and YTD (Hours drop); Revenue (4) and
 *   Profitability % (3) keep all; EBITDA keeps Client, EBITDA this month and YTD (Revenue and
 *   Staff cost drop, since EBITDA is their difference).
 * - Service line: Revenue keeps Service line, Revenue, EBITDA and Margin for this month (the three
 *   YTD columns drop); EBITDA (4), Profitability % (3) and Cost (4) keep all.
 */

export type CellFormat = 'money' | 'pct' | 'hours' | 'text';
/**
 * `calc` is how the figure follows from the other cells of its table, as arithmetic over the tokens
 * `src/lib/mis/report/calc.ts` reads (`{i:N}` a row of the same column, `{c:M}` a column of the same
 * row, `{sum}` the rows above, `{plain}` the plain rows); the Excel report writes it as the cell's
 * formula. `how` says the same in words; the Excel report shows it when the pointer rests on the cell.
 */
export type TableCell = { value: number | string | null; format: CellFormat; calc?: string; how?: string };
export type TableRow = {
  cells: TableCell[];
  kind?: 'total' | 'subtotal' | 'rest';
  /** The row's performance band (Client and Service line sections), drawn as a dot before its name. */
  band?: Band;
};

export type ViewChart =
  /**
   * `format: 'pct'`: the items are margins; each slice is labelled with its own margin and the centre is the firm's.
   * `format: 'count'`: the items are numbers of clients or service lines (a Profitability % view drawn as
   * a donut of margin ranges); the centre is the count unless `centreFormat` says otherwise.
   * `centreFormat`: how the centre figure is written when it is not in the slices' format (the firm's
   * margin in the middle of a donut of margin ranges).
   */
  | { kind: 'donut'; items: ChartItem[]; centreLabel: string; centre: number; format?: 'money' | 'pct' | 'count'; centreFormat?: 'money' | 'pct' | 'count' }
  | { kind: 'bar'; items: ChartItem[]; format: 'money' | 'pct' }
  /** `plain`: the items drawn as a line of their own values (not the revenue-to-profit walk). */
  | {
      kind: 'line';
      steps: ProfitStep[];
      plain?: boolean;
      format?: 'money' | 'pct';
    }
  | {
      kind: 'pair';
      items: Array<{ label: string; a: number; b: number }>;
      aLabel: string;
      bLabel: string;
    };

export type SectionModel = {
  section: MisSectionKey;
  view: string;
  /** The section's menu of views, without any the book hides (set by `sectionModel`). */
  viewMenu?: Array<{ key: string; label: string }>;
  title: string;
  viewLabel: string;
  /** The chart's heading, e.g. "Staff cost by client". */
  chartTitle: string;
  chart: ViewChart;
  /** The table's heading, e.g. "Client cost analysis". */
  tableTitle: string;
  head: string[];
  rows: TableRow[];
  /** A line under the table: how a figure is worked out, or what YTD leaves out. */
  note: string | null;
  /** Set when the view cannot be drawn this month, with what to upload. The chart and rows are then empty. */
  empty: string | null;
  /** The chart type drawn, once `sectionModel` has applied the viewer's choice. */
  chartKind?: MisChartKind;
  /**
   * The column indexes the dashboard shows (always the first, the name column). Left out, the
   * dashboard shows every column. The Expand page, the Excel and the PDF always show every column.
   */
  compactCols?: number[];
  /**
   * The performance bands this month (src/lib/mis/bands.ts), on the Client and Service line sections
   * once there is revenue to judge by. Renderers print `bandRuleText(bands)` under the chart and, on
   * margin bars, draw a dashed line at `bands.average`.
   */
  bands?: BandRule;
  /**
   * What the view draws when Donut is picked, when that is not its own chart turned round (owner,
   * 10 Dec 2026): the EBITDA view's share of the profit, and the Profitability % views' margin ranges.
   */
  donut?: Extract<ViewChart, { kind: 'donut' }>;
};

/** Plain rows the dashboard shows before it points to the full table on the Expand page. */
export const COMPACT_ROW_LIMIT = 5;

/**
 * The table as the dashboard shows it (owner, 2 Dec 2026: "only the visual representation, some
 * lines in the table which are important and the total"): the first five plain rows in their own
 * order, every subtotal and total where it stands (EBITDA stays between Overheads and Other income),
 * no "rest" rows, and only the view's `compactCols`. `cut` says whether anything was left out, so the
 * dashboard can link to the full table. Pure.
 */
export function compactTable(m: Pick<SectionModel, 'head' | 'rows' | 'compactCols'>, limit = COMPACT_ROW_LIMIT): { head: string[]; rows: TableRow[]; cut: boolean } {
  const cols = m.compactCols?.filter((i) => i >= 0 && i < m.head.length) ?? null;
  let plain = 0;
  const rows = m.rows.filter((r) => (r.kind ? r.kind !== 'rest' : ++plain <= limit));
  const pick = <T>(xs: T[]): T[] => (cols ? cols.map((i) => xs[i]) : xs);
  return {
    head: pick(m.head),
    rows: rows.map((r) => ({ ...r, cells: pick(r.cells) })),
    cut: rows.length < m.rows.length || Boolean(cols && cols.length < m.head.length),
  };
}

/**
 * Rows stretched to `length` with the trailing total rows on the last lines (owner, 3 Dec 2026: the
 * totals of tables side by side sit on one line, and a shorter table keeps its ruled rows empty above
 * its total instead of ending early). The trailing rows `isTotal` picks move to the end; `blank()`
 * rows fill the gap between the body and them. Rows without a trailing total simply end in blanks.
 * The Excel MIS sheet (`paddedLines`) and the PDF both use this one rule. Pure.
 */
export function padToTotals<T>(rows: T[], length: number, isTotal: (row: T) => boolean, blank: () => T): T[] {
  let cut = rows.length;
  while (cut > 0 && isTotal(rows[cut - 1])) cut--;
  const fill = Array.from({ length: Math.max(0, length - rows.length) }, blank);
  return [...rows.slice(0, cut), ...fill, ...rows.slice(cut)];
}

const money = (value: number | null | undefined): TableCell => ({
  value: value ?? null,
  format: 'money',
});
const ratio = (value: number | null | undefined): TableCell => ({
  value: value ?? null,
  format: 'pct',
});
const text = (value: string): TableCell => ({ value, format: 'text' });
const hrs = (value: number | null | undefined): TableCell => ({
  value: value ?? null,
  format: 'hours',
});
const div = (a: number | null | undefined, b: number | null | undefined): number | null => (a === null || a === undefined || !b ? null : a / b);
const isSome = (v: number): boolean => Math.abs(v) >= 0.5;
/** A number inside a `calc`: to the paisa, a negative in brackets. */
const num = (v: number): string => {
  const t = (Math.round(v * 100) / 100).toFixed(2);
  return v < 0 ? `(${t})` : t;
};
/** The cell with how it is worked out: the arithmetic (kept only on a figure) and the words. */
const calc = (cell: TableCell, expr: string | null, how?: string): TableCell => ({
  ...cell,
  ...(expr && typeof cell.value === 'number' ? { calc: expr } : {}),
  ...(how ? { how } : {}),
});
/** The same words on every figure of a row that has none of its own. */
const explain = (cells: TableCell[], how: string): TableCell[] => cells.map((c, i) => (i === 0 || c.how || c.format === 'text' ? c : { ...c, how }));

const HOW = {
  revenue: 'Revenue: income from operations, from the trial balance.',
  direct: 'Direct costs: the cost heads marked Direct, mainly the pay of staff on client work.',
  overheads: 'Overheads: the service lines’ own overheads plus corporate overheads.',
  ebitda: 'EBITDA = Revenue − Direct costs − Overheads.',
  otherIncome: 'Other income: income outside operations, such as interest on deposits.',
  depInt: 'Depreciation plus interest for the period.',
  tax: 'Tax: the tax charge for the period.',
  pat: 'PAT = EBITDA + Other income − Depreciation and interest − Tax.',
  ebitdaPct: 'EBITDA % = EBITDA ÷ Revenue.',
  staffCost: 'Staff cost = each person’s gross pay ÷ their hours in the month × their hours on this client, added up over everyone who worked on it, plus the pay of EOR staff whose cost center is this client.',
  clientEbitda: 'Client EBITDA = client revenue − staff cost on the client − its share of other overheads (allocated by revenue).',
  clientMargin: 'Client margin = (client revenue − staff cost − its share of other overheads) ÷ client revenue.',
  otherOverheads:
    'Other overheads are costs not related to any specific client (such as rent, corporate salaries, software and travel). This client’s share = total other overheads × its revenue ÷ total client revenue.',
  firmMargin: 'Firm EBITDA % = the firm’s EBITDA ÷ its revenue, after all costs.',
  lineEbitda: 'Line EBITDA = line revenue − its direct costs − its own overheads − its share of corporate overheads.',
  lineCost: 'Line cost = its direct costs + its own overheads + its share of corporate overheads.',
  lineMargin: 'Line margin = line EBITDA ÷ line revenue.',
} as const;

/** The column headings for this month and YTD: "Nov-26" and "YTD Apr–Nov". */
export function periodLabels(snap: MisSnapshot): {
  month: string;
  ytd: string;
} {
  const from = snap.ytd?.from ?? null;
  return {
    month: monthLabel(snap.month),
    ytd: from ? `YTD ${monthLabel(from).slice(0, 3)}–${monthLabel(snap.month).slice(0, 3)}` : 'YTD',
  };
}

/** "YTD adds Apr-26 to Nov-26; Jun-26 has no figures yet." — null when every month is in. */
export function ytdNote(ytd: MisYtd | null | undefined): string | null {
  if (!ytd) return 'YTD is not available for this version.';
  if (!ytd.missing.length) return null;
  return `YTD excludes ${ytd.missing.map(monthLabel).join(', ')}: no figures uploaded yet.`;
}

/** At most `top` chart items; the rest are added up as "Others". Order is kept, so colours match the table. */
function capItems(items: ChartItem[], top: number): ChartItem[] {
  if (items.length <= top) return items;
  const rest = items.slice(top - 1).reduce((t, i) => t + i.value, 0);
  const others: ChartItem = { label: `Others (${items.length - top + 1})`, value: rest };
  // "Others" stands for several rows of different bands, so it has none of its own.
  if (items.some((i) => i.band)) others.band = 'none';
  return [...items.slice(0, top - 1), others];
}

/**
 * The donut of a banded section (owner, 10 Dec 2026): one slice per band, however many rows there
 * are, sized by `value` and named "Good · 7 clients", with the band's first names as its legend note.
 * Rows of value below half a rupee are left out. Bands with nothing in them have no slice.
 */
/** How many clients a banded bar chart shows at each end (owner, 10 Dec 2026: "top 5 and bottom 5"). */
export const BAR_ENDS = 5;

/**
 * A banded client bar chart, best first: the top `BAR_ENDS` and the bottom `BAR_ENDS` clients, with
 * the clients in between as one grey bar ("8 clients in between") whose figure `middle` works out
 * (their EBITDA added up, or their combined margin). With few clients every one is drawn. The table
 * under the chart keeps every client.
 */
function topAndBottom<T>(rows: T[], item: (r: T) => ChartItem, middle: (mid: T[]) => number): ChartItem[] {
  const sorted = rows.map((r) => ({ r, i: item(r) })).sort((a, b) => b.i.value - a.i.value);
  if (sorted.length <= BAR_ENDS * 2 + 1) return sorted.map((x) => x.i);
  const mid = sorted.slice(BAR_ENDS, sorted.length - BAR_ENDS);
  const names = mid.map((x) => x.i.label);
  return [
    ...sorted.slice(0, BAR_ENDS).map((x) => x.i),
    { label: `${mid.length} clients in between`, value: middle(mid.map((x) => x.r)), band: 'none', note: bandMembersLine(names), members: names },
    ...sorted.slice(-BAR_ENDS).map((x) => x.i),
  ];
}

/** How many items a donut of amounts names before the rest become one grey "Others (n)" slice (owner, 10 Dec 2026: top 6 + Others). */
export const DONUT_NAMED = 6;

/**
 * A donut of amounts (owner, 10 Dec 2026): each slice is an item's share of the whole, the
 * `DONUT_NAMED` biggest by name, best first, and the rest added up as one grey "Others (n)" slice
 * whose legend line names them (a single one left over keeps its name, in grey). Slices carry no
 * performance band: Good, Average and Bad stay on the bars and the tables. A row with no margin of
 * its own (band 'none', such as "Unallocated") stays grey. Items below zero (a client's loss) come
 * after the slices, so the donut lists them under the ring instead of drawing them.
 */
export function shareSlices(items: ChartItem[]): ChartItem[] {
  const shown: ChartItem[] = items
    .filter((i) => i.value > 0.5)
    .sort((a, b) => b.value - a.value)
    .map((i) => ({ label: i.label, value: i.value, ...(i.band === 'none' ? { band: 'none' as const } : {}) }));
  const below: ChartItem[] = items.filter((i) => i.value < -0.5).map((i) => ({ label: i.label, value: i.value }));
  if (shown.length <= DONUT_NAMED) return [...shown, ...below];
  const rest = shown.slice(DONUT_NAMED);
  if (rest.length === 1) return [...shown.slice(0, DONUT_NAMED), { ...rest[0], band: 'none' }, ...below];
  const names = rest.map((i) => i.label);
  const others: ChartItem = { label: `Others (${rest.length})`, value: rest.reduce((t, i) => t + i.value, 0), band: 'none', note: bandMembersLine(names), members: names };
  return [...shown.slice(0, DONUT_NAMED), others, ...below];
}

/**
 * A Profitability % donut (owner, 10 Dec 2026, "percentage-wise separation"): margins cannot be
 * added up into a whole, so a slice per client would mean nothing. Instead the clients or service
 * lines are grouped into the fixed margin ranges of `MARGIN_RANGES` (50% and above, 10-point steps
 * down to 0%, then Loss). Each slice is the number in its range, named "40% – 50% · 6 clients",
 * with the names, best margin first, as its legend line. Empty ranges have no slice. Items marked
 * `noCost` (revenue with no cost charged to them) are one grey "No cost allocated" slice, not 100%.
 */
export function rangeSlices(items: Array<{ name: string; margin: number; noCost?: boolean }>, noun: [string, string]): ChartItem[] {
  const slice = (label: string, band: Band, mine: typeof items): ChartItem => {
    const names = [...mine].sort((a, b) => b.margin - a.margin).map((x) => x.name);
    return { label: `${label} · ${names.length} ${names.length === 1 ? noun[0] : noun[1]}`, value: names.length, band, note: bandMembersLine(names), members: names };
  };
  const out = MARGIN_RANGES.map((r) => ({ key: r.key, mine: items.filter((x) => !x.noCost && marginRangeOf(x.margin) === r.key) }))
    .filter((g) => g.mine.length)
    .map((g) => slice(BAND_LABELS[g.key], g.key, g.mine));
  const free = items.filter((x) => x.noCost);
  if (free.length) out.push(slice('No cost allocated', 'none', free));
  return out;
}

function base(snap: MisSnapshot, section: MisSectionKey, view: string): Pick<SectionModel, 'section' | 'view' | 'title' | 'viewLabel' | 'note' | 'empty'> {
  return {
    section,
    view,
    title: SECTION_TITLES[section],
    viewLabel: viewLabel(section, view),
    note: ytdNote(snap.ytd),
    empty: null,
  };
}

/* ------------------------------------------------------------------------------------------ */
/* 1. Organisation level                                                                       */
/* ------------------------------------------------------------------------------------------ */

const PNL: Array<{
  key: keyof OrgPnl;
  label: string;
  kind?: TableRow['kind'];
}> = [
  { key: 'revenue', label: 'Revenue' },
  { key: 'direct', label: 'Direct costs' },
  { key: 'overheads', label: 'Overheads' },
  { key: 'ebitda', label: 'EBITDA', kind: 'subtotal' },
  { key: 'otherIncome', label: 'Other income' },
  { key: 'depInt', label: 'Depreciation + Interest' },
  { key: 'tax', label: 'Tax' },
  { key: 'pat', label: 'PAT', kind: 'total' },
];

/** The two P&L rows that follow from the rows above them, by row number in `PNL`. */
const PNL_CALC: Partial<Record<keyof OrgPnl, string>> = { ebitda: '{i:0}-{i:1}-{i:2}', pat: '{i:3}+{i:4}-{i:5}-{i:6}' };

export function orgView(snap: MisSnapshot, view: OrgView): SectionModel {
  const p = periodLabels(snap);
  const s = snap.statement;
  const now = orgPnl(s);
  const ytd = snap.ytd ?? null;
  const b = base(snap, 'org', view);

  if (view === 'cost') {
    const own = s.heads.filter((h) => (h.type === 'direct' || h.type === 'overhead') && isSome(h.amount)).sort((x, y) => y.amount - x.amount);
    const ytdHeads = new Map((ytd?.heads ?? []).map((h) => [h.headId, h.amount]));
    // Heads with a YTD figure but nothing this month still belong in the table.
    const extra = (ytd?.heads ?? []).filter((h) => !own.some((o) => o.headId === h.headId) && isSome(h.amount));
    const total = now.direct + now.overheads;
    const pctOfRevenue = `{c:2}/${num(s.revenue)}`;
    const HOW_PCT_REV = '% of revenue = this cost ÷ the month’s revenue.';
    const HOW_TOTAL = 'Total cost = every cost above added up (direct costs plus overheads).';
    const rows: TableRow[] = [...own, ...extra.map((h) => ({ ...h, amount: 0 }))].map((h) => ({
      cells: explain(
        [
          text(h.name),
          text(h.type === 'direct' ? 'Direct' : 'Overhead'),
          money(h.amount),
          calc(ratio(div(h.amount, s.revenue)), pctOfRevenue, HOW_PCT_REV),
          money(ytd ? (ytdHeads.get(h.headId) ?? 0) : null),
        ],
        'The total of this cost head’s ledgers in the trial balance.',
      ),
    }));
    // Costs booked straight to a line with no head of their own (rare) keep the total exact.
    const rest = total - own.reduce((t, h) => t + h.amount, 0);
    const restYtd = ytd ? ytd.pnl.direct + ytd.pnl.overheads - (ytd.heads ?? []).reduce((t, h) => t + h.amount, 0) : null;
    if (isSome(rest) || (restYtd !== null && isSome(restYtd)))
      rows.push({
        kind: 'rest',
        cells: explain(
          [text('Other costs'), text(''), money(rest), calc(ratio(div(rest, s.revenue)), pctOfRevenue, HOW_PCT_REV), money(restYtd)],
          'Costs booked straight to a service line, with no cost head of their own.',
        ),
      });
    rows.push({
      kind: 'total',
      cells: [
        text('Total cost'),
        text(''),
        calc(money(total), '{sum}', HOW_TOTAL),
        calc(ratio(div(total, s.revenue)), pctOfRevenue, HOW_PCT_REV),
        calc(money(ytd ? ytd.pnl.direct + ytd.pnl.overheads : null), '{sum}', HOW_TOTAL),
      ],
    });
    return {
      ...b,
      chartTitle: 'Where the costs went',
      chart: {
        kind: 'donut',
        items: capItems(
          own.map((h) => ({ label: h.name, value: h.amount })),
          7,
        ),
        centreLabel: 'Total cost',
        centre: total,
      },
      tableTitle: 'Cost structure',
      head: ['Cost head', 'Type', p.month, '% of revenue', p.ytd],
      rows,
      compactCols: [0, 2, 4],
    };
  }

  if (view === 'contribution') {
    const steps = orgSteps(s);
    const STEP_CALC: Array<string | null> = [null, null, null, '{i:0}+{i:1}+{i:2}', null, null, null, '{i:3}+{i:4}+{i:5}+{i:6}'];
    const STEP_HOW = [
      HOW.revenue,
      `${HOW.direct} Shown as a minus, because it takes away from revenue.`,
      `${HOW.overheads} Shown as a minus.`,
      'EBITDA = Revenue plus the two cost steps above (they are minus figures).',
      HOW.otherIncome,
      `${HOW.depInt} Shown as a minus.`,
      `${HOW.tax} Shown as a minus.`,
      'PAT = EBITDA plus the three steps after it (other income, less depreciation and interest, less tax).',
    ];
    const ytdSteps: number[] | null = ytd ? [ytd.pnl.revenue, -ytd.pnl.direct, -ytd.pnl.overheads, ytd.pnl.ebitda, ytd.pnl.otherIncome, -ytd.pnl.depInt, -ytd.pnl.tax, ytd.pnl.pat] : null;
    return {
      ...b,
      chartTitle: 'Revenue to profit',
      chart: { kind: 'line', steps },
      tableTitle: 'Profit contribution',
      head: ['Step', p.month, p.ytd],
      rows: steps.map((st, i) => ({
        kind: st.label === 'PAT' ? 'total' : st.kind === 'total' && i > 0 ? 'subtotal' : undefined,
        cells: explain([text(st.label), calc(money(st.value), STEP_CALC[i], STEP_HOW[i]), calc(money(ytdSteps ? ytdSteps[i] : null), STEP_CALC[i], STEP_HOW[i])], STEP_HOW[i]),
      })),
    };
  }

  if (view === 'mvy') {
    const n = ytd?.months.length ?? 0;
    const avg = (v: number | undefined) => (ytd && n ? v! / n : null);
    const measures: Array<{
      label: string;
      key: 'revenue' | 'ebitda' | 'pat';
    }> = [
      { label: 'Revenue', key: 'revenue' },
      { label: 'EBITDA', key: 'ebitda' },
      { label: 'PAT', key: 'pat' },
    ];
    // EBITDA and PAT written as the sum of their parts, which this table does not show, so the formula carries the figures.
    const partsOf = (key: 'revenue' | 'ebitda' | 'pat', v: OrgPnl): string | null =>
      key === 'ebitda' ? `${num(v.revenue)}-${num(v.direct)}-${num(v.overheads)}` : key === 'pat' ? `${num(v.ebitda)}+${num(v.otherIncome)}-${num(v.depInt)}-${num(v.tax)}` : null;
    const rows: TableRow[] = measures.map((m) => ({
      cells: explain(
        [
          text(m.label),
          calc(money(now[m.key]), partsOf(m.key, now)),
          calc(money(avg(ytd?.pnl[m.key])), n ? `{c:3}/${n}` : null, `YTD average per month = the year to date ÷ ${n} month${n === 1 ? '' : 's'} with figures.`),
          calc(money(ytd ? ytd.pnl[m.key] : null), ytd ? partsOf(m.key, ytd.pnl) : null),
        ],
        HOW[m.key],
      ),
    }));
    rows.push({
      cells: [
        text('EBITDA %'),
        ...[s.ebitdaPct, ytd?.ebitdaPct ?? null, ytd?.ebitdaPct ?? null].map((v) => calc(ratio(v), '{i:1}/{i:0}', `${HOW.ebitdaPct} Each column divides its own EBITDA by its own revenue.`)),
      ],
    });
    return {
      ...b,
      chartTitle: n ? `${p.month} against the average month of the year (${n} month${n === 1 ? '' : 's'})` : `${p.month} against the year`,
      chart: {
        kind: 'pair',
        aLabel: p.month,
        bLabel: 'YTD monthly average',
        items: measures.map((m) => ({
          label: m.label,
          a: now[m.key],
          b: avg(ytd?.pnl[m.key]) ?? 0,
        })),
      },
      tableTitle: 'Monthly vs YTD',
      head: ['Measure', p.month, 'YTD avg / month', p.ytd],
      rows,
    };
  }

  // P&L composition: where each rupee of revenue went.
  return {
    ...b,
    chartTitle: 'Where the revenue went',
    chart: {
      kind: 'donut',
      items: [
        { label: 'Direct costs', value: now.direct, tone: 3 },
        { label: 'Overheads', value: now.overheads, tone: 1 },
        { label: 'EBITDA', value: now.ebitda, tone: 0 },
      ],
      centreLabel: 'Total revenue',
      centre: now.revenue,
    },
    tableTitle: 'Organisation P&L summary',
    head: ['Particulars', p.month, p.ytd],
    rows: PNL.map((r) => ({
      kind: r.kind,
      cells: explain([text(r.label), calc(money(now[r.key]), PNL_CALC[r.key] ?? null), calc(money(ytd ? ytd.pnl[r.key] : null), PNL_CALC[r.key] ?? null)], HOW[r.key]),
    })),
  };
}

/* ------------------------------------------------------------------------------------------ */
/* 2. Client level                                                                             */
/* ------------------------------------------------------------------------------------------ */

type ClientPair = {
  name: string;
  now: ClientRow | null;
  ytd: ClientRow | null;
};

/**
 * This month's clients in the order the client section uses everywhere (highest revenue first, or
 * highest staff cost without a sales file), then clients seen only earlier in the year. The order
 * is the same in every view, so a client keeps its colour.
 */
function clientPairs(snap: MisSnapshot): ClientPair[] {
  const rows = clientRows(snap);
  const key = (name: string) => partyKey(name) || name.trim().toLowerCase();
  const ytdRows = snap.ytd?.clients ?? [];
  const ytdBy = new Map(ytdRows.map((r) => [key(r.customer), r]));
  const out: ClientPair[] = rows.map((r) => ({
    name: r.customer,
    now: r,
    ytd: ytdBy.get(key(r.customer)) ?? null,
  }));
  const seen = new Set(rows.map((r) => key(r.customer)));
  for (const r of ytdRows) if (!seen.has(key(r.customer))) out.push({ name: r.customer, now: null, ytd: r });
  return out;
}

/** The clients that count in the revenue views: revenue this month or in the year, or staff cost this month. */
function clientsWithRevenue(pairs: ClientPair[]): ClientPair[] {
  return pairs.filter((x) => (x.now?.revenue ?? null) !== null || (x.ytd?.revenue ?? null) !== null || (x.now?.cost ?? 0) > 0);
}

/**
 * Each client's performance band this month (src/lib/mis/bands.ts), by its EBITDA margin after its
 * share of other overheads, as in EBITDA by Client. Every client view reads the same bands, so a
 * client keeps its colour across the four views. Null without a sales file or client revenue.
 */
function clientBanding(snap: MisSnapshot, pairs: ClientPair[]): { rule: BandRule; band: (x: ClientPair) => RankedBand | 'none' } | null {
  if (!hasClientRevenue(snap)) return null;
  const withRevenue = clientsWithRevenue(pairs);
  const oh = otherOverheads(snap, withRevenue);
  if (!(oh.base > 0)) return null;
  const ebitda = (x: ClientPair) => (x.now ? (x.now.revenue ?? 0) - (x.now.cost ?? 0) - oh.now(x) : 0);
  const now = withRevenue.filter((x) => x.now);
  const rule = bandRule(
    now.reduce((t, x) => t + Math.max(0, x.now!.revenue ?? 0), 0),
    now.reduce((t, x) => t + ebitda(x), 0),
    'clients',
  );
  if (!rule) return null;
  return { rule, band: (x) => (x.now ? bandOf(rule, x.now.revenue, ebitda(x)) : 'none') };
}

/**
 * How many of this month's clients sit in each band (the MIS email's "Client health" line, owner,
 * 10 Dec 2026). Clients with no margin of their own are left out. Null when the month has no bands.
 */
export function clientHealth(snap: MisSnapshot): { good: number; average: number; bad: number; rule: BandRule } | null {
  const pairs = clientPairs(snap);
  const banding = clientBanding(snap, pairs);
  if (!banding) return null;
  const count = { good: 0, average: 0, bad: 0 };
  for (const x of clientsWithRevenue(pairs)) {
    if (!x.now) continue;
    const band = banding.band(x);
    if (band !== 'none') count[band] += 1;
  }
  return count.good + count.average + count.bad ? { ...count, rule: banding.rule } : null;
}

const NEEDS_SALES = 'Upload the month’s sales file (Upload data ▸ Client revenue) to see revenue by client.';
const NEEDS_TIMESHEET = 'Upload the entomo timesheet (Upload data ▸ Timesheet) to see staff cost by client.';

export function clientView(snap: MisSnapshot, view: ClientView): SectionModel {
  const p = periodLabels(snap);
  const b = base(snap, 'clients', view);
  const pairs = clientPairs(snap);
  const ytdOn = Boolean(snap.ytd);
  const revenueNow = hasClientRevenue(snap);
  const sum = (f: (x: ClientPair) => number | null | undefined) => pairs.reduce((t, x) => t + (f(x) ?? 0), 0);
  const banding = clientBanding(snap, pairs);
  const bandOfPair = (x: ClientPair): Band | undefined => banding?.band(x);
  const blank = (title: string, why: string): SectionModel => ({
    ...b,
    chartTitle: title,
    chart: { kind: 'bar', items: [], format: 'money' },
    tableTitle: title,
    head: [],
    rows: [],
    empty: why,
  });

  if (view === 'cost') {
    const withCost = pairs.filter((x) => (x.now?.cost ?? null) !== null || (x.ytd?.cost ?? null) !== null);
    if (!withCost.length) return blank('Client cost analysis', NEEDS_TIMESHEET);
    const oh = otherOverheads(snap, withCost);
    const firmCost = snap.statement.direct + snap.statement.directOverheads + snap.statement.corporateOverheads;
    const firmCostYtd = snap.ytd ? snap.ytd.pnl.direct + snap.ytd.pnl.overheads : null;
    const items = withCost.filter((x) => (x.now?.cost ?? 0) > 0.5).map((x) => ({ label: x.name, value: x.now!.cost! }));
    return {
      ...b,
      ...(banding ? { bands: banding.rule } : {}),
      chartTitle: 'Staff cost by client',
      chart: {
        kind: 'donut',
        // Each client's share of the staff cost: the six biggest, then Others (owner, 10 Dec 2026).
        items: shareSlices(items),
        centreLabel: 'Total staff cost',
        centre: sum((x) => x.now?.cost),
      },
      tableTitle: 'Client cost analysis',
      head: ['Client', 'Hours', `Cost ${p.month}`, `Cost ${p.ytd}`],
      compactCols: [0, 2, 3],
      rows: [
        ...[...withCost]
          .sort((a, c) => (c.now?.cost ?? 0) - (a.now?.cost ?? 0))
          .map((x) => ({
            band: bandOfPair(x),
            cells: explain(
              [
                text(x.name),
                calc(hrs(x.now?.hours ?? null), null, 'Hours booked to this client in the entomo timesheet this month.'),
                money(x.now?.cost ?? null),
                money(ytdOn ? (x.ytd?.cost ?? 0) : null),
              ],
              HOW.staffCost,
            ),
          })),
        // The clients' staff cost, then the costs no client carries, then the firm's total cost, which
        // is the same total as the Organisation and Service line sections (owner, 3 Dec 2026).
        {
          kind: 'subtotal',
          cells: explain(
            [
              text('Staff cost charged to clients'),
              calc(hrs(Math.round(sum((x) => x.now?.hours) * 100) / 100), '{plain}'),
              calc(money(sum((x) => x.now?.cost)), '{plain}'),
              calc(money(ytdOn ? sum((x) => x.ytd?.cost) : null), '{plain}'),
            ],
            'Staff cost charged to clients = the clients above added up.',
          ),
        },
        {
          kind: 'rest',
          cells: explain(
            [text('Other overheads (not related to any specific client)'), hrs(null), money(oh.pool), money(oh.poolYtd)],
            'Other overheads = the firm’s total cost − the staff cost charged to clients: costs not related to any specific client, such as rent, corporate salaries, software and travel.',
          ),
        },
        {
          kind: 'total',
          cells: explain(
            [
              text('Total cost'),
              calc(hrs(Math.round(sum((x) => x.now?.hours) * 100) / 100), '{i:-3}'),
              calc(money(firmCost), '{i:-3}+{i:-2}'),
              calc(money(firmCostYtd), ytdOn ? '{i:-3}+{i:-2}' : null),
            ],
            'Total cost = staff cost charged to clients + other overheads. It is the firm’s total cost, the same as in the Organisation and Service line sections.',
          ),
        },
      ],
      note: [
        ytdNote(snap.ytd),
        'Staff cost is each person’s salary split by their timesheet hours on the client; EOR staff are charged in full to the client in their cost center. Internal and pre-sales time is not a client.',
        'Other overheads are costs not related to any specific client; this table shows them in one row, and EBITDA by Client allocates them over the clients in proportion to revenue.',
      ]
        .filter(Boolean)
        .join(' '),
    };
  }

  if (!revenueNow) return blank(view === 'revenue' ? 'Revenue by client' : view === 'ebitda' ? 'EBITDA by client' : 'Client profitability', NEEDS_SALES);
  const firmRevenue = snap.statement.revenue;
  const firmYtd = snap.ytd?.pnl ?? null;
  const withRevenue = clientsWithRevenue(pairs);

  if (view === 'revenue') {
    const ordered = withRevenue.filter((x) => (x.now?.revenue ?? null) !== null || (x.ytd?.revenue ?? null) !== null);
    const clientsNow = sum((x) => x.now?.revenue);
    const clientsYtd = sum((x) => x.ytd?.revenue);
    const SHARE = '{c:1}/{i:-1,c:1}';
    const HOW_SHARE = 'Share = this revenue ÷ the firm’s total revenue for the month.';
    const HOW_REST = 'Revenue in the trial balance that the sales file does not name = total revenue − the clients above.';
    const rows: TableRow[] = ordered.map((x) => ({
      band: bandOfPair(x),
      cells: explain(
        [text(x.name), money(x.now?.revenue ?? 0), calc(ratio(div(x.now?.revenue ?? 0, firmRevenue)), SHARE, HOW_SHARE), money(ytdOn ? (x.ytd?.revenue ?? 0) : null)],
        'Revenue invoiced to this client, from the sales file.',
      ),
    }));
    const restNow = firmRevenue - clientsNow;
    const restYtd = firmYtd ? firmYtd.revenue - clientsYtd : null;
    if (isSome(restNow) || (restYtd !== null && isSome(restYtd)))
      rows.push({
        kind: 'rest',
        cells: [
          text('Revenue not in the sales file'),
          calc(money(restNow), '{i:-1}-{plain}', HOW_REST),
          calc(ratio(div(restNow, firmRevenue)), SHARE, HOW_SHARE),
          calc(money(restYtd), '{i:-1}-{plain}', HOW_REST),
        ],
      });
    rows.push({
      kind: 'total',
      cells: explain(
        [text('Total revenue'), calc(money(firmRevenue), '{sum}'), calc(ratio(firmRevenue ? 1 : null), null, 'The whole of the firm’s revenue: 100%.'), calc(money(firmYtd?.revenue ?? null), '{sum}')],
        'The firm’s total revenue = the clients above plus revenue the sales file does not name.',
      ),
    });
    return {
      ...b,
      ...(banding ? { bands: banding.rule } : {}),
      chartTitle: 'Revenue by client',
      chart: {
        kind: 'donut',
        // Each client's share of the revenue: the six biggest, then Others (owner, 10 Dec 2026).
        items: shareSlices(ordered.filter((x) => (x.now?.revenue ?? 0) > 0.5).map((x) => ({ label: x.name, value: x.now!.revenue! }))),
        centreLabel: 'Total revenue',
        centre: clientsNow,
      },
      tableTitle: 'Client revenue analysis',
      head: ['Client', `Revenue ${p.month}`, 'Share', `Revenue ${p.ytd}`],
      rows,
    };
  }

  const oh = otherOverheads(snap, withRevenue);
  // Client EBITDA after its share of other overheads (owner, 3 Dec 2026).
  const ebitdaNow = (x: ClientPair) => (x.now ? (x.now.revenue ?? 0) - (x.now.cost ?? 0) - oh.now(x) : 0);
  const ebitdaYtd = (x: ClientPair) => (x.ytd ? (x.ytd.revenue ?? 0) - (x.ytd.cost ?? 0) - oh.ytd(x) : 0);
  if (view === 'ebitda') return clientEbitdaTable(snap, b, withRevenue, oh, ebitdaNow, ebitdaYtd, p, banding);

  // Profitability %: client EBITDA ÷ client revenue. The revenue, the costs and the share are not in this table, so the formula carries them.
  const marginOf = (r: ClientRow | null, share: number) => (r?.revenue ? `(${num(r.revenue)}-${num(r.cost ?? 0)}-${num(share)})/${num(r.revenue)}` : null);
  const firmMargin = (p: { ebitda: number; revenue: number } | null | undefined) => (p?.revenue ? `${num(p.ebitda)}/${num(p.revenue)}` : null);
  const rows: TableRow[] = withRevenue.map((x) => ({
    band: bandOfPair(x),
    cells: [
      text(x.name),
      calc(ratio(div(ebitdaNow(x), x.now?.revenue)), marginOf(x.now, oh.now(x)), HOW.clientMargin),
      calc(ratio(ytdOn ? div(ebitdaYtd(x), x.ytd?.revenue) : null), marginOf(x.ytd, oh.ytd(x)), HOW.clientMargin),
    ],
  }));
  rows.push({
    kind: 'total',
    cells: [
      text('Firm (after all costs)'),
      calc(ratio(snap.statement.ebitdaPct), firmMargin(snap.statement), HOW.firmMargin),
      calc(ratio(snap.ytd?.ebitdaPct ?? null), firmMargin(snap.ytd?.pnl), HOW.firmMargin),
    ],
  });
  return {
    ...b,
    ...(banding ? { bands: banding.rule } : {}),
    chartTitle: 'EBITDA margin by client',
    chart: {
      kind: 'bar',
      format: 'pct',
      items: (() => {
        const shown = withRevenue.filter((x) => (x.now?.revenue ?? 0) > 0.5);
        const item = (x: ClientPair): ChartItem => ({ label: x.name, value: ebitdaNow(x) / x.now!.revenue!, ...(banding ? { band: banding.band(x) } : {}) });
        // With bands the bars run from the best margin to the worst, the top and bottom five with the rest between.
        if (!banding) return shown.map(item);
        return topAndBottom(shown, item, (mid) => mid.reduce((t, x) => t + ebitdaNow(x), 0) / mid.reduce((t, x) => t + x.now!.revenue!, 0));
      })(),
    },
    donut: {
      kind: 'donut',
      format: 'count',
      items: rangeSlices(
        withRevenue.filter((x) => (x.now?.revenue ?? 0) > 0.5).map((x) => ({ name: x.name, margin: ebitdaNow(x) / x.now!.revenue! })),
        ['client', 'clients'],
      ),
      centreLabel: 'Firm margin',
      centre: snap.statement.ebitdaPct ?? 0,
      centreFormat: 'pct',
    },
    tableTitle: 'Client profitability',
    head: ['Client', `Margin ${p.month}`, `Margin ${p.ytd}`],
    rows,
    note: [ytdNote(snap.ytd), 'Client margin = (revenue − staff cost − its share of other overheads) ÷ revenue.', OTHER_OH_NOTE].filter(Boolean).join(' '),
  };
}

/** The note every client view with other overheads carries, so the allocation is never hidden. */
const OTHER_OH_NOTE =
  'Note: Other overheads are costs not related to any specific client (such as rent, corporate salaries, software and travel). They are allocated over the clients in proportion to each client’s revenue: a client’s share = total other overheads × its revenue ÷ total client revenue.';

type OtherOverheads = {
  /** This month: the costs no client carries, and the client revenue they are spread over. */
  pool: number;
  base: number;
  poolYtd: number | null;
  baseYtd: number | null;
  /** A client's share this month and for the year to date. */
  now: (x: ClientPair) => number;
  ytd: (x: ClientPair) => number;
};

/**
 * Other overheads (owner, 3 Dec 2026): every direct cost and overhead that is not a client's own
 * staff cost, spread over the clients by their share of revenue. A client with no revenue takes no
 * share. When no client has revenue the pool cannot be spread and stays in its own row.
 */
function otherOverheads(snap: MisSnapshot, pairs: ClientPair[]): OtherOverheads {
  const s = snap.statement;
  const ytd = snap.ytd ?? null;
  const sum = (f: (x: ClientPair) => number | null | undefined) => pairs.reduce((t, x) => t + (f(x) ?? 0), 0);
  const pos = (n: number | null | undefined) => Math.max(0, n ?? 0);
  const pool = s.direct + s.directOverheads + s.corporateOverheads - sum((x) => x.now?.cost);
  const base = sum((x) => pos(x.now?.revenue));
  const poolYtd = ytd ? ytd.pnl.direct + ytd.pnl.overheads - sum((x) => x.ytd?.cost) : null;
  const baseYtd = ytd ? sum((x) => pos(x.ytd?.revenue)) : null;
  return {
    pool,
    base,
    poolYtd,
    baseYtd,
    now: (x) => (base > 0 ? (pool * pos(x.now?.revenue)) / base : 0),
    ytd: (x) => (poolYtd !== null && baseYtd ? (poolYtd * pos(x.ytd?.revenue)) / baseYtd : 0),
  };
}

/** EBITDA by client: revenue − staff cost − its share of other overheads, allocated by revenue. */
function clientEbitdaTable(
  snap: MisSnapshot,
  b: ReturnType<typeof base>,
  pairs: ClientPair[],
  oh: OtherOverheads,
  ebitdaNow: (x: ClientPair) => number,
  ebitdaYtd: (x: ClientPair) => number,
  p: { month: string; ytd: string },
  banding: { rule: BandRule; band: (x: ClientPair) => Band } | null = null,
): SectionModel {
  const s = snap.statement;
  const ytd = snap.ytd ?? null;
  const sum = (f: (x: ClientPair) => number | null | undefined) => pairs.reduce((t, x) => t + (f(x) ?? 0), 0);
  const TOTAL_COST = '{c:2}+{c:3}';
  const EBITDA = '{c:1}-{c:4}';
  const HOW_TOTAL_COST = 'Total cost = staff cost + its share of other overheads.';
  const HOW_UNNAMED = 'Revenue in the trial balance that the sales file does not name = total revenue − the clients above.';
  const share = oh.base > 0 ? `{c:1}*${num(oh.pool)}/${num(oh.base)}` : null;
  const rows: TableRow[] = pairs.map((x) => ({
    band: banding?.band(x),
    cells: [
      text(x.name),
      calc(money(x.now?.revenue ?? 0), null, 'Revenue invoiced to this client, from the sales file.'),
      calc(money(x.now?.cost ?? 0), null, HOW.staffCost),
      calc(money(oh.now(x)), share, HOW.otherOverheads),
      calc(money((x.now?.cost ?? 0) + oh.now(x)), TOTAL_COST, HOW_TOTAL_COST),
      calc(money(ebitdaNow(x)), EBITDA, HOW.clientEbitda),
      calc(
        money(ytd ? ebitdaYtd(x) : null),
        ytd ? `${num(x.ytd?.revenue ?? 0)}-${num(x.ytd?.cost ?? 0)}-${num(oh.ytd(x))}` : null,
        `${HOW.clientEbitda} April to this month.`,
      ),
    ],
  }));
  // Revenue in the trial balance that the sales file did not name: no staff cost and no share of other overheads.
  const revRest = s.revenue - sum((x) => x.now?.revenue);
  const revRestYtd = ytd ? ytd.pnl.revenue - sum((x) => x.ytd?.revenue) : null;
  if (isSome(revRest) || (revRestYtd !== null && isSome(revRestYtd)))
    rows.push({
      kind: 'rest',
      cells: explain(
        [
          text('Revenue not in the sales file'),
          calc(money(revRest), '{i:-1}-{plain}'),
          money(0),
          money(0),
          calc(money(0), TOTAL_COST),
          calc(money(revRest), EBITDA),
          calc(money(revRestYtd), ytd ? `${num(ytd.pnl.revenue)}-${num(sum((x) => x.ytd?.revenue))}` : null),
        ],
        HOW_UNNAMED,
      ),
    });
  // With no client revenue to spread them by, other overheads keep their own row so the total still adds up.
  const keepNow = oh.base > 0 ? 0 : oh.pool;
  const keepYtd = oh.poolYtd === null ? null : oh.baseYtd ? 0 : oh.poolYtd;
  if (isSome(keepNow) || (keepYtd !== null && isSome(keepYtd)))
    rows.push({
      kind: 'rest',
      cells: explain(
        [text('Other overheads (not related to any specific client)'), money(0), money(0), calc(money(keepNow), '{i:-1}-{plain}'), calc(money(keepNow), TOTAL_COST), calc(money(-keepNow), EBITDA), money(keepYtd === null ? null : -keepYtd)],
        'Other overheads that could not be allocated, because no client has revenue in the period.',
      ),
    });
  const staffTotal = sum((x) => x.now?.cost);
  rows.push({
    kind: 'total',
    cells: [
      text('Total = firm EBITDA'),
      calc(money(s.revenue), '{sum}', 'The firm’s total revenue = the rows above added up.'),
      calc(money(staffTotal), '{sum}', 'Staff cost charged to clients = the rows above added up.'),
      calc(money(s.revenue - s.ebitda - staffTotal), '{sum}', 'Total other overheads = the firm’s total cost − the staff cost charged to clients. The rows above add up to it.'),
      calc(money(s.revenue - s.ebitda), TOTAL_COST, 'Total cost = staff cost + other overheads: the firm’s total cost, the same as in the Organisation and Service line sections.'),
      calc(money(s.ebitda), EBITDA, 'Firm EBITDA = total revenue − staff cost − other overheads. The column above adds up to it.'),
      calc(money(ytd?.pnl.ebitda ?? null), '{sum}', 'Firm EBITDA for the year to date. The column above adds up to it.'),
    ],
  });
  const drawn = pairs.filter((x) => x.now && (x.now.revenue !== null || (x.now.cost ?? 0) > 0));
  const itemOf = (x: ClientPair): ChartItem => ({ label: x.name, value: ebitdaNow(x), ...(banding ? { band: banding.band(x) } : {}) });
  // With bands: best first, the top and bottom five clients and the rest as one bar between them.
  const items: ChartItem[] = banding ? topAndBottom(drawn, itemOf, (mid) => mid.reduce((t, x) => t + ebitdaNow(x), 0)) : drawn.map(itemOf);
  if (isSome(keepNow)) items.push({ label: 'Other overheads', value: -keepNow, ...(banding ? { band: 'none' as const } : {}) });
  return {
    ...b,
    ...(banding ? { bands: banding.rule } : {}),
    chartTitle: 'EBITDA by client (after other overheads)',
    chart: { kind: 'bar', format: 'money', items: banding ? items : capItems(items, 10) },
    // As a donut: each client's share of the profit made by the clients in profit; a loss is listed under the ring.
    donut: (() => {
      const slices = shareSlices([...drawn.map((x) => ({ label: x.name, value: ebitdaNow(x) })), ...(isSome(keepNow) ? [{ label: 'Other overheads', value: -keepNow }] : [])]);
      return { kind: 'donut' as const, items: slices, centreLabel: 'Clients in profit', centre: slices.reduce((t, i) => t + Math.max(0, i.value), 0) };
    })(),
    tableTitle: 'Client EBITDA analysis',
    head: ['Client', 'Revenue', 'Staff cost', 'Other overheads (allocated by revenue)', 'Total cost', `EBITDA ${p.month}`, `EBITDA ${p.ytd}`],
    rows,
    compactCols: [0, 4, 5, 6],
    note: [ytdNote(snap.ytd), 'Client EBITDA = client revenue − staff cost − its share of other overheads, so the column adds up to the firm’s EBITDA.', OTHER_OH_NOTE].filter(Boolean).join(' '),
  };
}

/* ------------------------------------------------------------------------------------------ */
/* 3. Service line level                                                                       */
/* ------------------------------------------------------------------------------------------ */

type LinePair = {
  id: string;
  name: string;
  revenue: number;
  cost: number;
  ebitda: number;
  yRevenue: number | null;
  yCost: number | null;
  yEbitda: number | null;
  /** The cost as "direct + own overheads + share of corporate overheads", for a formula; null when there is none. */
  costParts: string | null;
  yCostParts: string | null;
};

function linePairs(snap: MisSnapshot): LinePair[] {
  const ytd = snap.ytd ?? null;
  const ytdBy = new Map((ytd?.lines ?? []).map((l) => [l.serviceLineId, l]));
  const order = new Map(snap.serviceLines.map((l) => [l.id, l.sort]));
  const cost = (l: { direct: number; directOverheads: number; allocatedOverheads: number }) => l.direct + l.directOverheads + l.allocatedOverheads;
  const parts = (l: { direct: number; directOverheads: number; allocatedOverheads: number } | undefined) => (l ? `${num(l.direct)}+${num(l.directOverheads)}+${num(l.allocatedOverheads)}` : null);
  const ids = [...new Set([...snap.statement.lines.map((l) => l.serviceLineId), ...(ytd?.lines ?? []).map((l) => l.serviceLineId)])];
  return ids
    .map((id) => {
      const n = snap.statement.lines.find((l) => l.serviceLineId === id);
      const y = ytdBy.get(id);
      return {
        id,
        name: n?.name ?? y?.name ?? id,
        revenue: n?.revenue ?? 0,
        cost: n ? cost(n) : 0,
        ebitda: n?.ebitda ?? 0,
        yRevenue: ytd ? (y?.revenue ?? 0) : null,
        yCost: ytd ? (y ? cost(y) : 0) : null,
        yEbitda: ytd ? (y?.ebitda ?? 0) : null,
        costParts: parts(n),
        yCostParts: ytd ? parts(y) : null,
      };
    })
    .sort((a, b) => (order.get(a.id) ?? 999) - (order.get(b.id) ?? 999));
}

export function lineView(snap: MisSnapshot, view: LineView): SectionModel {
  const p = periodLabels(snap);
  const s = snap.statement;
  const ytd = snap.ytd ?? null;
  const b = base(snap, 'lines', view);
  const lines = linePairs(snap);
  const sum = (f: (l: LinePair) => number | null) => lines.reduce((t, l) => t + (f(l) ?? 0), 0);
  const firm = {
    revenue: s.revenue,
    cost: s.revenue - s.ebitda,
    ebitda: s.ebitda,
  };
  const firmY = ytd
    ? {
        revenue: ytd.pnl.revenue,
        cost: ytd.pnl.revenue - ytd.pnl.ebitda,
        ebitda: ytd.pnl.ebitda,
      }
    : null;
  // Revenue or cost no line carries (corporate OH not yet allocated, ledgers mapped to no line).
  // Below half a rupee (or cent) a remainder is rounding between separately rounded figures: shown as 0.
  const tiny = (n: number) => (Math.abs(n) < 0.5 ? 0 : n);
  const rest = { revenue: tiny(firm.revenue - sum((l) => l.revenue)), cost: tiny(firm.cost - sum((l) => l.cost)) };
  const restY = firmY ? { revenue: tiny(firmY.revenue - sum((l) => l.yRevenue)), cost: tiny(firmY.cost - sum((l) => l.yCost)) } : null;
  const hasRest = isSome(rest.revenue) || isSome(rest.cost) || Boolean(restY && (isSome(restY.revenue) || isSome(restY.cost)));
  const restName = 'Unallocated corporate OH / not on a line';
  const SHARE = '{c:1}/{i:-1,c:1}';
  const REST = '{i:-1}-{plain}';
  const HOW_LINE_REST = 'What no service line carries (corporate overheads not yet allocated, ledgers on no line) = the firm’s total − the lines above.';
  // Each line's band by its own margin against the lines' average margin (src/lib/mis/bands.ts). The
  // lines keep one slice each (there are only a few), coloured by band; "Unallocated" has no band.
  const rule = bandRule(sum((l) => Math.max(0, l.revenue)), sum((l) => l.ebitda), 'service lines');
  const bandOfLine = (l: LinePair): Band | undefined => (rule ? bandOf(rule, l.revenue, l.ebitda) : undefined);
  const lineItem = (l: LinePair, value: number): ChartItem => {
    const band = bandOfLine(l);
    if (!band) return { label: l.name, value };
    return { label: l.name, value, band, note: band === 'none' ? BAND_LABELS.none : `${BAND_LABELS[band]} · EBITDA ${l.revenue > 0 ? `${((l.ebitda / l.revenue) * 100).toFixed(1)}%` : 'with no revenue'}` };
  };
  const restItem = (value: number): ChartItem => ({ label: 'Unallocated', value, ...(rule ? { band: 'none' as const, note: BAND_LABELS.none } : {}) });
  const banded = rule ? { bands: rule } : {};

  if (view === 'ebitda') {
    const rows: TableRow[] = lines.map((l) => ({
      band: bandOfLine(l),
      cells: explain(
        [
          text(l.name),
          calc(money(l.ebitda), `${num(l.revenue)}-${num(l.cost)}`),
          calc(ratio(div(l.ebitda, firm.ebitda)), SHARE, 'Share = this EBITDA ÷ the firm’s EBITDA.'),
          calc(money(l.yEbitda), l.yRevenue === null ? null : `${num(l.yRevenue)}-${num(l.yCost ?? 0)}`),
        ],
        HOW.lineEbitda,
      ),
    }));
    if (hasRest)
      rows.push({
        kind: 'rest',
        cells: explain(
          [
            text(restName),
            calc(money(rest.revenue - rest.cost), REST),
            calc(ratio(div(rest.revenue - rest.cost, firm.ebitda)), SHARE, 'Share = this EBITDA ÷ the firm’s EBITDA.'),
            calc(money(restY ? restY.revenue - restY.cost : null), REST),
          ],
          HOW_LINE_REST,
        ),
      });
    rows.push({
      kind: 'total',
      cells: explain(
        [text('Total'), calc(money(firm.ebitda), '{sum}'), calc(ratio(firm.ebitda ? 1 : null), null, 'The whole of the firm’s EBITDA: 100%.'), calc(money(firmY?.ebitda ?? null), '{sum}')],
        'The firm’s EBITDA = the rows above added up, as in the P&L summary.',
      ),
    });
    const items = lines.map((l) => lineItem(l, l.ebitda));
    if (hasRest && isSome(rest.revenue - rest.cost)) items.push(restItem(rest.revenue - rest.cost));
    return {
      ...b,
      ...banded,
      chartTitle: 'EBITDA by service line',
      chart: { kind: 'bar', format: 'money', items },
      tableTitle: 'Service line EBITDA',
      head: ['Service line', `EBITDA ${p.month}`, 'Share', `EBITDA ${p.ytd}`],
      rows,
    };
  }

  if (view === 'pct') {
    const rows: TableRow[] = lines.map((l) => ({
      band: bandOfLine(l),
      cells: [
        text(l.name),
        calc(ratio(div(l.ebitda, l.revenue)), l.revenue ? `${num(l.ebitda)}/${num(l.revenue)}` : null, HOW.lineMargin),
        calc(ratio(div(l.yEbitda, l.yRevenue)), l.yRevenue ? `${num(l.yEbitda ?? 0)}/${num(l.yRevenue)}` : null, HOW.lineMargin),
      ],
    }));
    rows.push({
      kind: 'total',
      cells: [
        text('Firm (after all costs)'),
        calc(ratio(s.ebitdaPct), s.revenue ? `${num(s.ebitda)}/${num(s.revenue)}` : null, HOW.firmMargin),
        calc(ratio(ytd?.ebitdaPct ?? null), ytd?.pnl.revenue ? `${num(ytd.pnl.ebitda)}/${num(ytd.pnl.revenue)}` : null, HOW.firmMargin),
      ],
    });
    return {
      ...b,
      ...banded,
      chartTitle: 'EBITDA margin by service line',
      chart: {
        kind: 'bar',
        format: 'pct',
        items: lines.filter((l) => isSome(l.revenue)).map((l) => lineItem(l, l.ebitda / l.revenue)),
      },
      // As a donut: the lines grouped by margin range; a line with revenue but no cost is "No cost allocated", not 100%.
      donut: {
        kind: 'donut',
        format: 'count',
        items: rangeSlices(
          lines
            .filter((l) => isSome(l.revenue) || isSome(l.cost))
            .map((l) => (isSome(l.revenue) ? { name: l.name, margin: l.ebitda / l.revenue, noCost: !isSome(l.cost) } : { name: l.name, margin: -1 })),
          ['line', 'lines'],
        ),
        centreLabel: 'Firm margin',
        centre: s.ebitdaPct ?? 0,
        centreFormat: 'pct',
      },
      tableTitle: 'Service line profitability',
      head: ['Service line', `Margin ${p.month}`, `Margin ${p.ytd}`],
      rows,
      note: [ytdNote(snap.ytd), hasRest ? 'Line margins are before the unallocated corporate overhead; the firm row is after it.' : null].filter(Boolean).join(' ') || null,
    };
  }

  if (view === 'cost') {
    const rows: TableRow[] = lines.map((l) => ({
      band: bandOfLine(l),
      cells: explain(
        [text(l.name), calc(money(l.cost), l.costParts), calc(ratio(div(l.cost, firm.cost)), SHARE, 'Share = this cost ÷ the firm’s total cost.'), calc(money(l.yCost), l.yCostParts)],
        HOW.lineCost,
      ),
    }));
    if (hasRest)
      rows.push({
        kind: 'rest',
        cells: explain(
          [text(restName), calc(money(rest.cost), REST), calc(ratio(div(rest.cost, firm.cost)), SHARE, 'Share = this cost ÷ the firm’s total cost.'), calc(money(restY?.cost ?? null), REST)],
          HOW_LINE_REST,
        ),
      });
    rows.push({
      kind: 'total',
      cells: explain(
        [text('Total cost'), calc(money(firm.cost), '{sum}'), calc(ratio(firm.cost ? 1 : null), null, 'The whole of the firm’s cost: 100%.'), calc(money(firmY?.cost ?? null), '{sum}')],
        'The firm’s total cost = the rows above added up (direct costs + overheads).',
      ),
    });
    // Each line's share of the cost (owner, 10 Dec 2026: no band colours on a donut).
    const items: ChartItem[] = lines.map((l) => ({ label: l.name, value: l.cost }));
    if (isSome(rest.cost)) items.push(restItem(rest.cost));
    return {
      ...b,
      ...banded,
      chartTitle: 'Cost by service line',
      chart: {
        kind: 'donut',
        items: shareSlices(items),
        centreLabel: 'Total cost',
        centre: firm.cost,
      },
      tableTitle: 'Service line cost',
      head: ['Service line', `Cost ${p.month}`, 'Share', `Cost ${p.ytd}`],
      rows,
    };
  }

  // Revenue by service line, with EBITDA and margin beside it for the month and the year.
  const rows: TableRow[] = lines.map((l) => ({
    band: bandOfLine(l),
    cells: [
      text(l.name),
      calc(money(l.revenue), null, 'Revenue booked to this service line.'),
      calc(money(l.ebitda), `{c:1}-${num(l.cost)}`, HOW.lineEbitda),
      calc(ratio(div(l.ebitda, l.revenue)), '{c:2}/{c:1}', HOW.lineMargin),
      calc(money(l.yRevenue), null, 'Revenue booked to this service line, April to this month.'),
      calc(money(l.yEbitda), l.yRevenue === null ? null : `{c:4}-${num(l.yCost ?? 0)}`, `${HOW.lineEbitda} April to this month.`),
      calc(ratio(div(l.yEbitda, l.yRevenue)), '{c:5}/{c:4}', HOW.lineMargin),
    ],
  }));
  if (hasRest)
    rows.push({
      kind: 'rest',
      cells: explain(
        [
          text(restName),
          calc(money(rest.revenue), REST),
          calc(money(rest.revenue - rest.cost), REST),
          ratio(null),
          calc(money(restY?.revenue ?? null), REST),
          calc(money(restY ? restY.revenue - restY.cost : null), REST),
          ratio(null),
        ],
        HOW_LINE_REST,
      ),
    });
  rows.push({
    kind: 'total',
    cells: [
      text('Total'),
      calc(money(firm.revenue), '{sum}', 'The firm’s total revenue = the rows above added up.'),
      calc(money(firm.ebitda), '{sum}', 'The firm’s EBITDA = the rows above added up.'),
      calc(ratio(s.ebitdaPct), '{c:2}/{c:1}', HOW.firmMargin),
      calc(money(firmY?.revenue ?? null), '{sum}', 'The firm’s total revenue, April to this month = the rows above added up.'),
      calc(money(firmY?.ebitda ?? null), '{sum}', 'The firm’s EBITDA, April to this month = the rows above added up.'),
      calc(ratio(ytd?.ebitdaPct ?? null), '{c:5}/{c:4}', HOW.firmMargin),
    ],
  });
  return {
    ...b,
    ...banded,
    chartTitle: 'Revenue by service line',
    chart: {
      kind: 'donut',
      items: shareSlices(lines.map((l) => ({ label: l.name, value: l.revenue }))),
      centreLabel: 'Total revenue',
      centre: firm.revenue,
    },
    tableTitle: 'Service line financial analysis',
    head: ['Service line', 'Revenue', 'EBITDA', 'Margin', `Revenue ${p.ytd}`, `EBITDA ${p.ytd}`, `Margin ${p.ytd}`],
    rows,
    compactCols: [0, 1, 2, 3],
  };
}

/* ------------------------------------------------------------------------------------------ */

export function sectionView(snap: MisSnapshot, section: MisSectionKey, view: string): SectionModel {
  const m = section === 'org' ? orgView(snap, view as OrgView) : section === 'clients' ? clientView(snap, view as ClientView) : lineView(snap, view as LineView);
  return { ...m, rows: withoutCycles(m.rows) };
}

/**
 * A table's formulas must never point at each other in a circle: Excel warns on opening and
 * LibreOffice shows #VALUE!. A "rest" row worked out as the total less the rows above (`{i:-1}`)
 * and a total that adds up every row above (`{sum}`) in the same column would be such a circle,
 * so in that column the rest row keeps its figure and its words but not its formula, and the total
 * stays the sum of every row, the rest included.
 */
export function withoutCycles(rows: TableRow[]): TableRow[] {
  const last = rows.length - 1;
  if (last < 1) return rows;
  const sums = new Set(rows[last].cells.map((c, i) => (c.calc?.includes('{sum}') ? i : -1)).filter((i) => i >= 0));
  if (!sums.size) return rows;
  return rows.map((r, at) =>
    at === last
      ? r
      : {
          ...r,
          cells: r.cells.map((c, i) => {
            if (!sums.has(i) || !c.calc || !/\{i:-1\}/.test(c.calc)) return c;
            const { calc: _dropped, ...rest } = c;
            void _dropped;
            return rest;
          }),
        },
  );
}

/**
 * The same view drawn as another chart type (src/lib/mis/views.ts, `chartKindsFor`). Only the
 * chart changes; the table and the figures stay. Items keep their order and tones, so colours match.
 */
export function withChartKind(m: SectionModel, kind: MisChartKind): SectionModel {
  const c = m.chart;
  if (m.empty || c.kind === 'pair' || c.kind === kind) return m;
  const format = c.kind === 'bar' ? c.format : c.kind === 'line' ? (c.format ?? 'money') : 'money';
  const items: ChartItem[] = c.kind === 'line' ? c.steps.map((st) => ({ label: st.label, value: st.value })) : c.items;
  // A view with a donut of its own (EBITDA's share of the profit, Profitability %'s margin ranges) draws that.
  if (kind === 'donut' && m.donut) return { ...m, chart: m.donut };
  if (kind === 'bar') return { ...m, chart: { kind: 'bar', items, format } };
  if (kind === 'line')
    return {
      ...m,
      chart: {
        kind: 'line',
        plain: true,
        format,
        steps: items.map((i) => ({
          label: i.label,
          value: i.value,
          kind: 'total' as const,
        })),
      },
    };
  if (format === 'pct') {
    // A margin donut: slices for the margins above zero; the centre is the firm's margin from the total row.
    const firm = m.rows.find((r) => r.kind === 'total')?.cells[1]?.value;
    return {
      ...m,
      chart: { kind: 'donut', format: 'pct', items: items.filter((i) => i.value > 0), centreLabel: 'Firm margin', centre: typeof firm === 'number' ? firm : 0 },
    };
  }
  const centre = items.reduce((t, i) => t + Math.max(0, i.value), 0);
  return {
    ...m,
    chart: { kind: 'donut', items, centreLabel: 'Total', centre },
  };
}

/** One section in its view and chart type. */
export function sectionModel(snap: MisSnapshot, section: MisSectionKey, chosenView: string, chosen?: MisChartKind | null): SectionModel {
  // A view the book hides is never drawn: the section falls back to its first visible view.
  const viewMenu = visibleViewOptions(section, snap.hiddenViews) as Array<{ key: string; label: string }>;
  const view = viewMenu.some((o) => o.key === chosenView) ? chosenView : viewMenu[0].key;
  const m = sectionView(snap, section, view);
  return {
    ...withChartKind(m, chartKindFor(section, view, chosen)),
    chartKind: chartKindFor(section, view, chosen),
    viewMenu,
  };
}

/** The three sections in the views and chart types chosen. */
export function sectionViews(snap: MisSnapshot, views: MisViews, charts: Partial<MisCharts> = {}): SectionModel[] {
  return (['org', 'clients', 'lines'] as const).map((k) => sectionModel(snap, k, views[k], charts[k]));
}
