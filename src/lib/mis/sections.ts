import type { ClientRow, MisSnapshot, OrgPnl, Statement } from './model';

/**
 * MIS — the figures behind the dashboard's three sections (owner, 1 Dec 2026), in one place so the
 * page, the Excel report and the PDF draw exactly the same numbers. Pure.
 *
 *  1. Organisation level: revenue down to PAT.
 *  2. Client level revenue: revenue, hours, staff cost and margin per client.
 *  3. Service line revenue: revenue, cost and EBITDA per service line.
 */

export type ChartItem = { label: string; value: number };
/** One point of the crypto line: a `total` is a running figure (Revenue, EBITDA, PAT); a `delta` moves it. */
export type ProfitStep = { label: string; value: number; kind: 'total' | 'delta' };

/** Revenue to PAT as the crypto line walks it. */
export function orgSteps(s: Statement): ProfitStep[] {
  return [
    { label: 'Revenue', value: s.revenue, kind: 'total' },
    { label: 'Direct', value: -s.direct, kind: 'delta' },
    { label: 'Overheads', value: -(s.directOverheads + s.corporateOverheads), kind: 'delta' },
    { label: 'EBITDA', value: s.ebitda, kind: 'total' },
    { label: 'Other income', value: s.otherIncome, kind: 'delta' },
    { label: 'Dep + Int', value: -(s.depreciation + s.interest), kind: 'delta' },
    { label: 'Tax', value: -s.tax, kind: 'delta' },
    { label: 'PAT', value: s.pat, kind: 'total' },
  ];
}

/** The running level after each step, for drawing the crypto line as plain points. */
export function orgLevels(s: Statement): ChartItem[] {
  let level = 0;
  return orgSteps(s).map((st) => {
    level = st.kind === 'total' ? st.value : level + st.value;
    return { label: st.label, value: level };
  });
}

/** The organisation's bar graph: the headline amounts side by side. */
export function orgBars(s: Statement): ChartItem[] {
  return [
    { label: 'Revenue', value: s.revenue },
    { label: 'Direct costs', value: s.direct },
    { label: 'Overheads', value: s.directOverheads + s.corporateOverheads },
    { label: 'EBITDA', value: s.ebitda },
    { label: 'Tax', value: s.tax },
    { label: 'PAT', value: s.pat },
  ];
}

/**
 * The organisation's donut: where the month's income went. The slices add up to revenue plus other
 * income; a slice at or below zero (a loss, a tax credit) is left out, since a donut cannot draw it.
 */
export function orgSlices(s: Statement): ChartItem[] {
  return [
    { label: 'Direct costs', value: s.direct },
    { label: 'Overheads', value: s.directOverheads + s.corporateOverheads },
    { label: 'Dep + Int', value: s.depreciation + s.interest },
    { label: 'Tax', value: s.tax },
    { label: 'Profit (PAT)', value: s.pat },
  ].filter((i) => i.value > 0.5);
}

/** The P&L headline rows, as frozen for "last month" beside this month. */
export function orgPnl(s: Statement): OrgPnl {
  return {
    revenue: s.revenue,
    direct: s.direct,
    overheads: s.directOverheads + s.corporateOverheads,
    ebitda: s.ebitda,
    otherIncome: s.otherIncome,
    depInt: s.depreciation + s.interest,
    tax: s.tax,
    pat: s.pat,
  };
}

const PNL_ROWS: Array<{ key: keyof OrgPnl; label: string; total?: boolean }> = [
  { key: 'revenue', label: 'Revenue' },
  { key: 'direct', label: 'Direct costs' },
  { key: 'overheads', label: 'Overheads' },
  { key: 'ebitda', label: 'EBITDA', total: true },
  { key: 'otherIncome', label: 'Other income' },
  { key: 'depInt', label: 'Dep + Int' },
  { key: 'tax', label: 'Tax' },
  { key: 'pat', label: 'PAT', total: true },
];

/** The P&L rows shown beside the organisation chart, with last month's figure when known. */
export function orgStatementRows(snap: MisSnapshot): Array<{ label: string; now: number; before: number | null; total: boolean }> {
  const now = orgPnl(snap.statement);
  const before = snap.previousPnl ?? null;
  return PNL_ROWS.map((r) => ({ label: r.label, now: now[r.key], before: before ? before[r.key] : null, total: Boolean(r.total) }));
}

/** The client rows: the snapshot's own, else (versions published before 2 Dec 2026) the entomo customers. */
export function clientRows(snap: MisSnapshot): ClientRow[] {
  if (snap.clients) return snap.clients.rows;
  return (snap.salary?.customers ?? []).filter((c) => c.kind === 'customer').map((c) => ({ customer: c.customer, revenue: null, hours: c.hours, cost: c.cost, margin: null }));
}

/** True when the month has a sales file, so the client section shows revenue; else it shows staff cost. */
export function hasClientRevenue(snap: MisSnapshot): boolean {
  return Boolean(snap.clients?.source);
}

/** The client chart: the top clients by revenue (by staff cost without a sales file); the rest are summed as "Others". */
export function clientItems(snap: MisSnapshot, top = 8): ChartItem[] {
  const revenue = hasClientRevenue(snap);
  const items = clientRows(snap)
    .map((r) => ({ label: r.customer, value: (revenue ? r.revenue : r.cost) ?? 0 }))
    .filter((i) => i.value > 0.5)
    .sort((a, b) => b.value - a.value);
  if (items.length <= top) return items;
  const rest = items.slice(top - 1).reduce((t, i) => t + i.value, 0);
  return [...items.slice(0, top - 1), { label: `Others (${items.length - top + 1})`, value: rest }];
}

/** The service line chart: revenue per line. */
export function lineItems(snap: MisSnapshot): ChartItem[] {
  return snap.statement.lines.map((l) => ({ label: l.name, value: l.revenue }));
}

/** Each line's revenue split into its full cost and its EBITDA, for the "where each line's revenue goes" bars. */
export function lineSplit(snap: MisSnapshot): Array<{ label: string; revenue: number; cost: number; ebitda: number; ebitdaPct: number | null }> {
  return snap.statement.lines.map((l) => ({
    label: l.name,
    revenue: l.revenue,
    cost: l.direct + l.directOverheads + l.allocatedOverheads,
    ebitda: l.ebitda,
    ebitdaPct: l.ebitdaPct,
  }));
}
