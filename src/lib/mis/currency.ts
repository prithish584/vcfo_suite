import type { ClientRow, Kpis, MisSnapshot, OrgPnl, SalarySummary, Statement } from './model';
import { buildYtd, type YtdPart } from './ytd';

/**
 * MIS in US dollars (owner, 2 Dec 2026: "an option of choosing the currency, in dollars as well as
 * in INR, default rupees"). The books are in INR; a viewer who picks USD sees every amount divided
 * by the month's INR-per-USD rate, the usual accounting practice (Ind AS 21) the owner chose:
 *
 *  - P&L figures (revenue, costs, EBITDA, other income, depreciation, interest, tax, PAT), client
 *    and salary figures at the month's **average** rate (the mean of the month's daily rates);
 *  - Cash & Bank, a closing balance, at the **month-end** rate (the last rate on or before the
 *    month's last day);
 *  - YTD as each month at its own average rate, added up, never the YTD in INR at one rate;
 *  - last month's figures (the "vs Oct-26" changes) at last month's rates.
 *
 * Ratios (EBITDA %, margins) do not change. Pure: the rates come from the firm's daily FX rates
 * (`fx_rates`, src/db/repositories/mis/fx.ts). A month with no rate cannot be shown in USD: the
 * whole snapshot stays in INR when this month has none, and a YTD month with none is left out of
 * YTD and named as missing.
 */

/** INR per one USD. */
export type MonthRate = { avg: number; close: number };
export type UsdRates = Record<string, MonthRate | null | undefined>;

export function previousMonthKey(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

function statementIn(s: Statement, r: MonthRate): Statement {
  const d = (n: number) => n / r.avg;
  return {
    ...s,
    revenue: d(s.revenue),
    direct: d(s.direct),
    grossContribution: d(s.grossContribution),
    directOverheads: d(s.directOverheads),
    corporateOverheads: d(s.corporateOverheads),
    unallocatedOverheads: d(s.unallocatedOverheads),
    ebitda: d(s.ebitda),
    otherIncome: d(s.otherIncome),
    depreciation: d(s.depreciation),
    interest: d(s.interest),
    pbt: d(s.pbt),
    tax: d(s.tax),
    pat: d(s.pat),
    cashClosing: s.cashClosing / r.close,
    heads: s.heads.map((h) => ({ ...h, amount: d(h.amount) })),
    lines: s.lines.map((l) => ({
      ...l,
      revenue: d(l.revenue),
      direct: d(l.direct),
      directOverheads: d(l.directOverheads),
      allocatedOverheads: d(l.allocatedOverheads),
      ebitda: d(l.ebitda),
    })),
    unmapped: s.unmapped.map((u) => ({
      ...u,
      monthAmount: d(u.monthAmount),
      closingSigned: u.closingSigned / r.close,
    })),
  };
}

const opt = (n: number | null, rate: number) => (n === null ? null : n / rate);

function clientsIn(rows: ClientRow[], r: MonthRate): ClientRow[] {
  return rows.map((c) => ({
    ...c,
    revenue: opt(c.revenue, r.avg),
    cost: opt(c.cost, r.avg),
    margin: opt(c.margin, r.avg),
  }));
}

function salaryIn(s: SalarySummary, r: MonthRate): SalarySummary {
  const d = (n: number) => n / r.avg;
  return {
    ...s,
    gross: d(s.gross),
    unallocated: d(s.unallocated),
    customers: s.customers.map((c) => ({
      ...c,
      cost: d(c.cost),
      byLine: Object.fromEntries(Object.entries(c.byLine).map(([k, v]) => [k, d(v)])),
    })),
    byLine: Object.fromEntries(Object.entries(s.byLine).map(([k, v]) => [k, d(v)])),
  };
}

function pnlIn(p: OrgPnl, r: MonthRate): OrgPnl {
  return Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v / r.avg])) as OrgPnl;
}

/** The YTD parts in USD, each at its own month's average rate; parts with no rate are left out. */
export function ytdPartsIn(parts: YtdPart[], rates: UsdRates): YtdPart[] {
  return parts.flatMap((p) => {
    const r = rates[p.month];
    return r
      ? [
          {
            month: p.month,
            statement: statementIn(p.statement, r),
            clients: clientsIn(p.clients, r),
          },
        ]
      : [];
  });
}

/**
 * The snapshot in USD. `missing` lists the months that had no rate: when it holds this month the
 * snapshot is returned unchanged (still INR) and the page says why.
 */
export function snapshotInUsd(snap: MisSnapshot, rates: UsdRates): { snapshot: MisSnapshot; missing: string[] } {
  const r = rates[snap.month];
  if (!r) return { snapshot: snap, missing: [snap.month] };
  const missing: string[] = [];
  const prevMonth = previousMonthKey(snap.month);
  const pr = rates[prevMonth];
  if (snap.kpis.previous && !pr) missing.push(prevMonth);
  const statement = statementIn(snap.statement, r);
  const k = snap.kpis;
  const kpis: Kpis = {
    revenue: statement.revenue,
    ebitda: statement.ebitda,
    ebitdaPct: k.ebitdaPct,
    pat: statement.pat,
    cashClosing: statement.cashClosing,
    previous:
      k.previous && pr
        ? {
            revenue: k.previous.revenue / pr.avg,
            ebitda: k.previous.ebitda / pr.avg,
            ebitdaPct: k.previous.ebitdaPct,
            pat: k.previous.pat / pr.avg,
            cashClosing: k.previous.cashClosing / pr.close,
          }
        : null,
  };
  let ytd = snap.ytd ?? null;
  if (ytd) {
    if (ytd.parts?.length) {
      const inUsd = ytdPartsIn(ytd.parts, rates);
      for (const p of ytd.parts) if (!rates[p.month]) missing.push(p.month);
      ytd = buildYtd(snap.month, inUsd);
    } else ytd = null; // A version from before the parts were kept cannot be converted month by month.
  }
  return {
    missing: [...new Set(missing)].filter((m) => m !== snap.month),
    snapshot: {
      ...snap,
      currency: 'USD',
      fx: { avg: r.avg, close: r.close },
      statement,
      kpis,
      salary: snap.salary ? salaryIn(snap.salary, r) : snap.salary,
      clients: snap.clients
        ? {
            ...snap.clients,
            revenue: opt(snap.clients.revenue, r.avg),
            rows: clientsIn(snap.clients.rows, r),
          }
        : snap.clients,
      previousPnl: snap.previousPnl && pr ? pnlIn(snap.previousPnl, pr) : null,
      ytd,
    },
  };
}

/** "1 USD = ₹84.2134 (Nov-26 average) · cash at ₹84.70 (month end)". */
export function rateNote(snap: MisSnapshot, monthLabelText: string): string | null {
  if (snap.currency !== 'USD' || !snap.fx) return null;
  return `1 USD = ₹${snap.fx.avg.toFixed(4)} (${monthLabelText} average) · Cash & Bank at ₹${snap.fx.close.toFixed(4)} (month end)`;
}
