import { describe, expect, it } from 'vitest';
import type { BooksInvoice } from '@/lib/integrations/zoho/books';
import { invoiceAmount, revenueFromBooksInvoices } from './zoho-invoices';

const OCT = { from: '2026-10-01', to: '2026-10-31' };
let n = 0;
const inv = (over: Partial<BooksInvoice>): BooksInvoice => ({
  invoice_id: `i${++n}`,
  invoice_number: `INV-${n}`,
  customer_id: 'c1',
  customer_name: 'Client One',
  date: '2026-10-10',
  status: 'sent',
  total: 118,
  balance: 118,
  ...over,
});

describe('revenueFromBooksInvoices', () => {
  it('adds up the amount before tax per customer, ignoring case and spacing in the name', () => {
    const out = revenueFromBooksInvoices(
      [
        inv({ customer_name: 'Client One', sub_total: 100, total: 118 }),
        inv({ customer_name: ' client  one ', sub_total: 50, total: 59, status: 'paid' }),
        inv({ customer_name: 'Client Two', sub_total: 200, total: 236, status: 'overdue' }),
      ],
      OCT,
    );
    expect(out.parties).toEqual([
      { name: 'Client Two', revenue: 200, invoices: 1 },
      { name: 'Client One', revenue: 150, invoices: 2 },
    ]);
    expect(out.total).toBe(350);
    expect(out.invoices).toBe(3);
    expect(out.warnings).toEqual([]);
  });

  it('falls back to the total when Zoho sends no amount before tax, and says GST is included', () => {
    const out = revenueFromBooksInvoices([inv({ total: 118 }), inv({ sub_total: 100, total: 118 })], OCT);
    expect(out.total).toBe(218);
    expect(out.warnings).toEqual([expect.stringMatching(/^1 invoice came from Zoho without an amount before tax, so GST is included/)]);
  });

  it('leaves out draft, void, pending-approval and rejected invoices, and ones dated outside the month', () => {
    const out = revenueFromBooksInvoices(
      [
        inv({ sub_total: 100, status: 'draft' }),
        inv({ sub_total: 100, status: 'VOID' }),
        inv({ sub_total: 100, status: 'pending_approval' }),
        inv({ sub_total: 100, status: 'rejected' }),
        inv({ sub_total: 100, date: '2026-11-01' }),
        inv({ sub_total: 40, status: 'partially_paid' }),
      ],
      OCT,
    );
    expect(out.total).toBe(40);
    expect(out.invoices).toBe(1);
    expect(out.warnings).toContain('4 draft or void invoices were left out.');
    expect(out.warnings).toContain('1 invoice dated outside the month was left out.');
  });

  it('converts a foreign-currency invoice at its exchange rate, and prefers a base-currency amount', () => {
    const out = revenueFromBooksInvoices(
      [
        inv({ customer_name: 'Client Abroad', currency_code: 'USD', exchange_rate: 83.5, sub_total: 1000, total: 1000 }),
        inv({ customer_name: 'Client Abroad', currency_code: 'USD', exchange_rate: 80, sub_total: 10, bcy_sub_total: 820, total: 10 }),
        inv({ customer_name: 'Client One', currency_code: 'INR', exchange_rate: 1, sub_total: 500 }),
      ],
      OCT,
    );
    expect(out.parties).toEqual([
      { name: 'Client Abroad', revenue: 84320, invoices: 2 },
      { name: 'Client One', revenue: 500, invoices: 1 },
    ]);
    expect(out.warnings).toEqual(['1 invoice in another currency was converted to INR at the invoice\'s exchange rate.']);
  });

  it('keeps a foreign amount as it is, with a warning, when the exchange rate is missing', () => {
    const out = revenueFromBooksInvoices([inv({ currency_code: 'USD', sub_total: 10 })], OCT);
    expect(out.total).toBe(10);
    expect(out.warnings[0]).toMatch(/had no exchange rate/);
  });

  it('keeps an invoice with no customer name under a stand-in name, so the total stays right', () => {
    const out = revenueFromBooksInvoices([inv({ customer_name: '', sub_total: 10 })], OCT);
    expect(out.parties).toEqual([{ name: 'Customer with no name', revenue: 10, invoices: 1 }]);
    expect(out.warnings[0]).toMatch(/no customer name/);
  });

  it('gives no parties for a month with only drafts', () => {
    expect(revenueFromBooksInvoices([inv({ status: 'draft' })], OCT).parties).toEqual([]);
  });
});

describe('invoiceAmount', () => {
  it('reads the book currency as the base, so an INR book does not convert INR invoices', () => {
    expect(invoiceAmount(inv({ currency_code: 'inr', exchange_rate: 2, sub_total: 10 }))).toMatchObject({ amount: 10, converted: false });
    expect(invoiceAmount(inv({ currency_code: 'INR', exchange_rate: 0.012, sub_total: 1000 }), 'USD')).toMatchObject({ amount: 12, converted: true });
  });
});
