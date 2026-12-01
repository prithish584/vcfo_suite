import { clientKey } from '@/lib/receivables/client-key';
import { paise, type ClientRevenue, type ClientRow, type RevenueSource, type SalarySummary } from './model';

/**
 * MIS — puts each client's revenue (from the month's sales file) beside the hours and staff cost the
 * entomo split gives it (owner, 1 Dec 2026). Pure.
 *
 * Tally and Zoho write the legal name ("Acme Retail Private Limited") where the timesheet column is
 * set up with a short one ("Acme Retail"), so names are compared on a key with the company suffixes
 * removed. When the keys differ, a short key of four letters or more that starts exactly one long key
 * joins them (the receivables rule, `clientByPrefix`). A client found on one side only keeps its row
 * with the other side empty, so nothing is dropped and the totals still add up.
 */

export type SalesInput = { source: RevenueSource; parties: Array<{ name: string; revenue: number }> };

const SUFFIX = /\b(private|pvt|limited|ltd|llp|inc|llc|corp|corporation|co|company|plc|gmbh|pte|bv|sa|ag)\b/g;

/** "Acme Retail Pvt. Ltd." → "acmeretail". */
export function partyKey(name: string): string {
  return clientKey(name).replace(SUFFIX, ' ').replace(/\s+/g, '');
}

function prefixMatch(keys: string[], key: string): string | undefined {
  let best: string | undefined;
  let tie = false;
  for (const k of keys) {
    const [short, long] = k.length <= key.length ? [k, key] : [key, k];
    if (short.length < 4 || !long.startsWith(short)) continue;
    if (best === undefined) best = k;
    else tie = true;
  }
  return tie ? undefined : best;
}

export function mergeClients(sales: SalesInput | null, salary: SalarySummary | null): ClientRevenue | null {
  const customers = (salary?.customers ?? []).filter((c) => c.kind === 'customer');
  if (!sales && !customers.length) return null;

  const rows = new Map<string, ClientRow>();
  for (const c of customers) {
    const key = partyKey(c.customer) || c.customer.toLowerCase();
    const cur = rows.get(key);
    if (cur) {
      cur.hours = (cur.hours ?? 0) + c.hours;
      cur.cost = paise((cur.cost ?? 0) + c.cost);
    } else rows.set(key, { customer: c.customer, revenue: null, hours: c.hours, cost: c.cost, margin: null });
  }

  if (sales) {
    // Exact keys join first. A prefix join is made only when exactly one party picks that client,
    // so "Acme" in the timesheet joins neither "Acme Retail" nor "Acme Foods" when both are sold to.
    const costKeys = [...rows.keys()];
    const picks = sales.parties.map((p) => {
      const own = partyKey(p.name) || p.name.toLowerCase();
      return { p, own, key: rows.has(own) ? own : prefixMatch(costKeys, own) };
    });
    const prefixCount = new Map<string, number>();
    for (const x of picks) if (x.key && x.key !== x.own) prefixCount.set(x.key, (prefixCount.get(x.key) ?? 0) + 1);
    for (const { p, own, key } of picks) {
      const target = key && (key === own || prefixCount.get(key) === 1) ? key : own;
      const cur = rows.get(target);
      if (cur) cur.revenue = paise((cur.revenue ?? 0) + p.revenue);
      else rows.set(target, { customer: p.name, revenue: p.revenue, hours: null, cost: null, margin: null });
    }
  }

  // A client with revenue but no timesheet time has no staff cost here: its margin is its revenue.
  const list = [...rows.values()].map((r) => ({
    ...r,
    hours: r.hours === null ? null : Math.round(r.hours * 100) / 100,
    margin: r.revenue === null ? null : paise(r.revenue - (r.cost ?? 0)),
  }));
  list.sort((a, b) => (sales ? (b.revenue ?? -1) - (a.revenue ?? -1) || (b.cost ?? 0) - (a.cost ?? 0) : (b.cost ?? 0) - (a.cost ?? 0)));
  return {
    source: sales?.source ?? null,
    revenue: sales ? paise(sales.parties.reduce((t, p) => t + p.revenue, 0)) : null,
    rows: list,
  };
}
