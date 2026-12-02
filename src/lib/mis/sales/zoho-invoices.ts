import type { BooksInvoice } from '@/lib/integrations/zoho/books';

/**
 * MIS — a month's client revenue from Zoho Books invoices ("Sync from Zoho", owner 2 Dec 2026).
 * Pure. Revenue per customer is the invoice amount before tax, in the book's currency:
 *
 *  - Draft, void, pending-approval and rejected invoices are left out: they are not issued sales.
 *    Zoho documents an invoice's status as sent, draft, overdue, paid, void, unpaid, partially_paid
 *    or viewed; the two approval states appear only when the organisation uses invoice approvals.
 *  - The amount is `bcy_sub_total` (before tax, already in the base currency) when Zoho sends it,
 *    else `sub_total`, else `bcy_total`, else `total`. A total includes GST, so each invoice read
 *    from a total is counted in a warning.
 *  - An amount that is not already in the base currency is multiplied by the invoice's
 *    `exchange_rate` when its `currency_code` differs from the book's currency.
 *  - Invoices are grouped by customer name (case and spacing ignored; the first spelling is shown).
 *
 * Credit notes are not read, so a month with a credit note shows the revenue before it.
 */

export type ZohoRevenueParty = { name: string; revenue: number; invoices: number };

export type ZohoRevenue = {
  parties: ZohoRevenueParty[];
  total: number;
  /** Invoices counted in the revenue. */
  invoices: number;
  warnings: string[];
};

const SKIP_STATUS = new Set(['draft', 'void', 'pending_approval', 'rejected']);
const NO_NAME = 'Customer with no name';
const round2 = (n: number) => Math.round(n * 100) / 100;
const cleanName = (s: string | undefined | null) => (s ?? '').replace(/\s+/g, ' ').trim().slice(0, 160);
const isNum = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

type Amount = { amount: number; beforeTax: boolean; converted: boolean; noRate: boolean };

/** The invoice's amount before tax (when Zoho sends one) in the base currency. */
export function invoiceAmount(inv: BooksInvoice, baseCurrency = 'INR'): Amount {
  if (isNum(inv.bcy_sub_total)) return { amount: inv.bcy_sub_total, beforeTax: true, converted: false, noRate: false };
  const beforeTax = isNum(inv.sub_total);
  if (!beforeTax && isNum(inv.bcy_total)) return { amount: inv.bcy_total, beforeTax: false, converted: false, noRate: false };
  const raw = beforeTax ? (inv.sub_total as number) : Number(inv.total);
  const currency = (inv.currency_code ?? '').trim().toUpperCase();
  if (!currency || currency === baseCurrency.toUpperCase()) return { amount: raw, beforeTax, converted: false, noRate: false };
  const rate = Number(inv.exchange_rate);
  if (!(rate > 0)) return { amount: raw, beforeTax, converted: false, noRate: true };
  return { amount: raw * rate, beforeTax, converted: true, noRate: false };
}

export function revenueFromBooksInvoices(invoices: BooksInvoice[], opts: { from: string; to: string; baseCurrency?: string }): ZohoRevenue {
  const base = (opts.baseCurrency || 'INR').toUpperCase();
  const byKey = new Map<string, ZohoRevenueParty>();
  let left = 0;
  let outside = 0;
  let withTax = 0;
  let converted = 0;
  let noRate = 0;
  let noName = 0;
  let counted = 0;
  for (const inv of invoices) {
    if (SKIP_STATUS.has((inv.status ?? '').trim().toLowerCase())) {
      left += 1;
      continue;
    }
    // Zoho filters by date already; an invoice outside the month is never counted twice.
    if (inv.date && (inv.date < opts.from || inv.date > opts.to)) {
      outside += 1;
      continue;
    }
    const a = invoiceAmount(inv, base);
    if (!Number.isFinite(a.amount)) continue;
    counted += 1;
    if (!a.beforeTax) withTax += 1;
    if (a.converted) converted += 1;
    if (a.noRate) noRate += 1;
    let name = cleanName(inv.customer_name);
    if (!name) {
      noName += 1;
      name = NO_NAME;
    }
    const key = name.toLowerCase();
    const party = byKey.get(key) ?? { name, revenue: 0, invoices: 0 };
    party.revenue = round2(party.revenue + a.amount);
    party.invoices += 1;
    byKey.set(key, party);
  }
  const parties = [...byKey.values()].filter((p) => p.revenue !== 0).sort((a, b) => b.revenue - a.revenue || a.name.localeCompare(b.name));
  const warnings: string[] = [];
  if (withTax) warnings.push(`${plural(withTax, 'invoice came', 'invoices came')} from Zoho without an amount before tax, so GST is included in ${withTax === 1 ? 'its' : 'their'} revenue.`);
  if (converted) warnings.push(`${plural(converted, 'invoice', 'invoices')} in another currency ${converted === 1 ? 'was' : 'were'} converted to ${base} at the invoice's exchange rate.`);
  if (noRate) warnings.push(`${plural(noRate, 'invoice', 'invoices')} in another currency had no exchange rate; ${noRate === 1 ? 'its amount is' : 'their amounts are'} in the invoice currency.`);
  if (left) warnings.push(`${plural(left, 'draft or void invoice was', 'draft or void invoices were')} left out.`);
  if (outside) warnings.push(`${plural(outside, 'invoice', 'invoices')} dated outside the month ${outside === 1 ? 'was' : 'were'} left out.`);
  if (noName) warnings.push(`${plural(noName, 'invoice has', 'invoices have')} no customer name; ${noName === 1 ? 'it is' : 'they are'} shown as "${NO_NAME}".`);
  return { parties, total: round2(parties.reduce((t, p) => t + p.revenue, 0)), invoices: counted, warnings };
}
