import type { ClientRow, MisSnapshot, OrgPnl, Statement } from './model';

/**
 * MIS — the figures behind the dashboard's three sections (owner, 1 Dec 2026), in one place so the
 * page, the Excel report and the PDF draw exactly the same numbers. Pure.
 *
 *  1. Organisation level: revenue down to PAT.
 *  2. Client level revenue: revenue, hours, staff cost and margin per client.
 *  3. Service line revenue: revenue, cost and EBITDA per service line.
 */

/**
 * One figure of a chart. `tone` is the slot of the MIS chart palette (0 green, 1 blue, 2 purple,
 * 3 pink, 4 amber, 5 lime, as in the seniors' reference); without it the item's position is used,
 * so a client keeps its colour across the views of a section.
 */
export type ChartItem = {
  label: string;
  value: number;
  tone?: number;
  /**
   * The item's performance band (src/lib/mis/bands.ts), on the Client and Service line sections. When
   * set it decides the colour instead of `tone`: navy, orange, red, or grey for 'none'.
   */
  band?: import('./bands').Band;
  /** A second legend line, e.g. the first clients of a band or "Good · EBITDA 31.0%". */
  note?: string;
  /** Every name a band slice stands for, for the hover pop-up. */
  members?: string[];
};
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

/** The client rows: the snapshot's own, else (versions published before 2 Dec 2026) the entomo customers. */
export function clientRows(snap: MisSnapshot): ClientRow[] {
  if (snap.clients) return snap.clients.rows;
  return (snap.salary?.customers ?? []).filter((c) => c.kind === 'customer').map((c) => ({ customer: c.customer, revenue: null, hours: c.hours, cost: c.cost, margin: null }));
}

/** True when the month has a sales file, so the client section shows revenue; else it shows staff cost. */
export function hasClientRevenue(snap: MisSnapshot): boolean {
  return Boolean(snap.clients?.source);
}

