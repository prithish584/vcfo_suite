import { partyKey } from './clients';
import { paise, type ClientRow, type HeadTotal, type LineRow, type OrgPnl, type Statement } from './model';

/**
 * MIS — year to date (owner, 2 Dec 2026). The financial year starts in April, so YTD for Nov-26 is
 * Apr-26 to Nov-26. YTD adds up the months that have figures and names the ones that do not ("YTD
 * excludes Jun-26"), rather than refusing to show anything (owner's choice). Pure.
 *
 * Each month counts once: its published version when it has one (what the client was sent), else
 * its draft when a trial balance is applied. Client rows are joined on the same key the sales file
 * uses (`partyKey`), so "Acme Retail" and "Acme Retail Pvt Ltd" add up as one client.
 */

/** One month's figures, as YTD adds them. */
export type YtdPart = {
  month: string;
  statement: Statement;
  clients: ClientRow[];
};

export type MisYtd = {
  /** YYYY-MM of the first month of the financial year. */
  from: string;
  /** YYYY-MM of the month the YTD runs to. */
  to: string;
  /** Months that were added up, oldest first. */
  months: string[];
  /** Months of the year so far with no figures yet. */
  missing: string[];
  pnl: OrgPnl;
  /** EBITDA ÷ revenue for the year so far, or null without revenue. */
  ebitdaPct: number | null;
  /** Corporate overhead no service line took, for the service line tables. */
  unallocatedOverheads: number;
  /** Direct and overhead report heads, for the cost structure. */
  heads: HeadTotal[];
  lines: LineRow[];
  /** Clients with any figure in the year so far. */
  clients: ClientRow[];
  /** True when any month of the year had a sales file, so client revenue is known. */
  hasClientRevenue: boolean;
  /**
   * Each month that was added up, in INR as the books hold it, so YTD can be shown in US dollars
   * with each month at its own rate (src/lib/mis/currency.ts). Absent on versions published before
   * 2 Dec 2026, which therefore show no YTD in dollars.
   */
  parts?: YtdPart[];
};

/** "2026-11" → "2026-04"; "2027-02" → "2026-04". */
export function fyStart(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return `${m >= 4 ? y : y - 1}-04`;
}

/** The months of the financial year from April up to and including `month`. */
export function fyMonths(month: string): string[] {
  const out: string[] = [];
  let [y, m] = fyStart(month).split('-').map(Number);
  for (;;) {
    const key = `${y}-${String(m).padStart(2, '0')}`;
    out.push(key);
    if (key >= month) break;
    m += 1;
    if (m === 13) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

const add = (a: number | null, b: number | null): number | null => (a === null ? b : b === null ? a : a + b);

/** Adds up the months of the year so far. `parts` may hold months outside the year; they are ignored. */
export function buildYtd(month: string, parts: YtdPart[]): MisYtd {
  const months = fyMonths(month);
  const byMonth = new Map(parts.filter((p) => months.includes(p.month)).map((p) => [p.month, p]));
  const used = months.filter((m) => byMonth.has(m));
  const pnl: OrgPnl = {
    revenue: 0,
    direct: 0,
    overheads: 0,
    ebitda: 0,
    otherIncome: 0,
    depInt: 0,
    tax: 0,
    pat: 0,
  };
  let unallocated = 0;
  const heads = new Map<string, HeadTotal>();
  const lines = new Map<string, LineRow>();
  const clients = new Map<string, ClientRow>();
  let hasClientRevenue = false;

  for (const m of used) {
    const { statement: s, clients: rows } = byMonth.get(m)!;
    pnl.revenue += s.revenue;
    pnl.direct += s.direct;
    pnl.overheads += s.directOverheads + s.corporateOverheads;
    pnl.ebitda += s.ebitda;
    pnl.otherIncome += s.otherIncome;
    pnl.depInt += s.depreciation + s.interest;
    pnl.tax += s.tax;
    pnl.pat += s.pat;
    unallocated += s.unallocatedOverheads;
    for (const h of s.heads) {
      if (h.type !== 'direct' && h.type !== 'overhead') continue;
      const cur = heads.get(h.headId);
      if (cur) cur.amount += h.amount;
      else heads.set(h.headId, { ...h });
    }
    for (const l of s.lines) {
      const cur = lines.get(l.serviceLineId);
      if (cur) {
        cur.revenue += l.revenue;
        cur.direct += l.direct;
        cur.directOverheads += l.directOverheads;
        cur.allocatedOverheads += l.allocatedOverheads;
        cur.ebitda += l.ebitda;
        // The latest month's name and code win, so a renamed line shows its new name.
        cur.name = l.name;
        cur.code = l.code;
      } else lines.set(l.serviceLineId, { ...l });
    }
    for (const r of rows) {
      if (r.revenue !== null) hasClientRevenue = true;
      const key = partyKey(r.customer) || r.customer.toLowerCase();
      const cur = clients.get(key);
      if (cur) {
        cur.revenue = add(cur.revenue, r.revenue);
        cur.hours = add(cur.hours, r.hours);
        cur.cost = add(cur.cost, r.cost);
      } else clients.set(key, { ...r });
    }
  }

  const round = (o: OrgPnl): OrgPnl => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, paise(v)])) as OrgPnl;
  return {
    from: months[0],
    to: month,
    months: used,
    missing: months.filter((m) => !byMonth.has(m)),
    pnl: round(pnl),
    ebitdaPct: pnl.revenue ? pnl.ebitda / pnl.revenue : null,
    unallocatedOverheads: paise(unallocated),
    heads: [...heads.values()].map((h) => ({ ...h, amount: paise(h.amount) })),
    lines: [...lines.values()].map((l) => ({
      ...l,
      revenue: paise(l.revenue),
      direct: paise(l.direct),
      directOverheads: paise(l.directOverheads),
      allocatedOverheads: paise(l.allocatedOverheads),
      ebitda: paise(l.ebitda),
      ebitdaPct: l.revenue ? l.ebitda / l.revenue : null,
    })),
    clients: [...clients.values()].map((r) => ({
      ...r,
      revenue: r.revenue === null ? null : paise(r.revenue),
      cost: r.cost === null ? null : paise(r.cost),
      hours: r.hours === null ? null : Math.round(r.hours * 100) / 100,
      margin: r.revenue === null ? null : paise(r.revenue - (r.cost ?? 0)),
    })),
    hasClientRevenue,
    // The ledgers no head took are only for the checks; they are not kept per month.
    parts: used.map((m) => {
      const p = byMonth.get(m)!;
      return {
        month: p.month,
        statement: { ...p.statement, unmapped: [] },
        clients: p.clients,
      };
    }),
  };
}
