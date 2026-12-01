import { describe, expect, it } from 'vitest';
import { CONNECTOR_FINANCE_TEMPLATES, connectorFinanceBlock } from './from-connectors-finance';

const zohoInvoices = {
  source: 'Zoho Books',
  organisation: 'SBC Books',
  books: 'firm',
  company: 'Acme Private Limited',
  status: 'any',
  count: 14,
  totals: { invoiced: '₹20,000', outstanding: '₹10,000', invoicedValue: 20000, outstandingValue: 10000 },
  ageing: {
    buckets: [
      { label: 'Not yet due', amount: '₹0', value: 0, count: 0 },
      { label: '0–30 days', amount: '₹4,000', value: 4000, count: 1 },
      { label: '31–60 days', amount: '₹6,000', value: 6000, count: 1 },
      { label: '61–90 days', amount: '₹0', value: 0, count: 0 },
      { label: 'Over 90 days', amount: '₹0', value: 0, count: 0 },
    ],
    total: { amount: '₹10,000', value: 10000, count: 2 },
  },
  top: [
    { invoiceNumber: 'INV-2', customer: 'Acme Private Limited', date: '2026-10-20', status: 'paid', total: '₹10,000', balance: '₹0' },
    { invoiceNumber: 'INV-1', customer: 'Acme Private Limited', date: '2026-10-10', status: 'overdue', total: '₹10,000', balance: '₹10,000' },
  ],
};

describe('CONNECTOR_FINANCE_TEMPLATES', () => {
  it('maps every Zoho and Tally tool to a ledger or a table', () => {
    expect(CONNECTOR_FINANCE_TEMPLATES).toEqual({
      listZohoInvoices: 'ledger',
      getTallyLedgers: 'ledger',
      listZohoContacts: 'table',
      listZohoPayroll: 'table',
      listTallyVouchers: 'table',
      getTallyOutstanding: 'ledger',
    });
  });
});

describe('getTallyOutstanding card (ask-general 4.8)', () => {
  it('draws what each party owes, the overdue part in red, and the ageing bars', () => {
    const block = connectorFinanceBlock('getTallyOutstanding', {
      syncedAt: '2026-11-28T12:00:00.000Z',
      count: 2,
      totals: { outstanding: '₹3,800', overdue: '₹800' },
      ageing: [
        { label: 'Not yet due', amount: '₹3,000', value: 3000, invoices: 1 },
        { label: 'Over 90 days overdue', amount: '₹800', value: 800, invoices: 1 },
      ],
      parties: [
        { party: 'Acme Private Limited', outstanding: '₹3,000', overdue: '₹0', outstandingValue: 3000, overdueValue: 0, oldestDaysOverdue: 0 },
        { party: 'Beta LLP', outstanding: '₹800', overdue: '₹800', outstandingValue: 800, overdueValue: 800, oldestDaysOverdue: 151 },
      ],
    });
    expect(block).toMatchObject({
      type: 'ledger',
      title: 'Tally outstanding · synced 28 Nov 2026',
      total: { label: 'Outstanding', amount: '₹3,800' },
      rows: [
        { label: 'Acme Private Limited', amount: '₹3,000' },
        { label: 'Beta LLP', amount: '₹800', tone: 'bad', sub: 'Overdue ₹800 · oldest 151 days' },
      ],
    });
    expect((block as { buckets: unknown[] }).buckets).toHaveLength(2);
    expect(connectorFinanceBlock('getTallyOutstanding', { error: 'no_sync' })).toBeNull();
  });
});

describe('connectorFinanceBlock', () => {
  it('draws Zoho invoices as a ledger with the invoiced total and the ageing bars', () => {
    const block = connectorFinanceBlock('listZohoInvoices', zohoInvoices);
    expect(block).toMatchObject({
      type: 'ledger',
      title: 'Zoho Books · Acme Private Limited (2 of 14)',
      total: { label: 'Invoiced', amount: '₹20,000' },
      rows: [
        { label: 'INV-2 · Acme Private Limited', amount: '₹10,000', tone: 'ok' },
        { label: 'INV-1 · Acme Private Limited', amount: '₹10,000', tone: 'bad', sub: '10 Oct 2026 · Overdue · due ₹10,000' },
      ],
    });
    expect(block?.type === 'ledger' && block.buckets?.length).toBe(5);
  });

  it('shows the balance and the outstanding total for an unpaid list', () => {
    const block = connectorFinanceBlock('listZohoInvoices', { ...zohoInvoices, status: 'unpaid' });
    expect(block).toMatchObject({ total: { label: 'Outstanding', amount: '₹10,000' }, rows: [{ amount: '₹0' }, { amount: '₹10,000' }] });
  });

  it('draws Tally ledgers with the sync day in the title and months as bars', () => {
    const block = connectorFinanceBlock('getTallyLedgers', {
      syncedAt: '2026-11-28T20:00:00.000Z',
      count: 2,
      totals: { sales: '₹3,900', receipts: '₹2,500' },
      salesByMonth: [
        { label: 'Sep 2026', amount: '₹2,500', value: 2500 },
        { label: 'Oct 2026', amount: '₹1,400', value: 1400 },
      ],
      top: [{ party: 'Acme Private Limited', sales: '₹3,500', receipts: '₹2,500', vouchers: 3 }],
    });
    // 20:00 UTC is the next day in IST.
    expect(block).toMatchObject({
      type: 'ledger',
      title: 'Tally ledgers · synced 29 Nov 2026 (1 of 2)',
      total: { label: 'Sales', amount: '₹3,900' },
      rows: [{ label: 'Acme Private Limited', amount: '₹3,500', sub: 'Receipts ₹2,500 · 3 vouchers' }],
      buckets: [{ label: 'Sep 2026' }, { label: 'Oct 2026' }],
    });
  });

  it('draws Tally vouchers, Zoho contacts and payroll runs as tables', () => {
    expect(
      connectorFinanceBlock('listTallyVouchers', {
        syncedAt: '2026-11-28T12:00:00.000Z',
        count: 1,
        top: [{ date: '2026-10-20', voucherNo: 'R-9', party: 'Acme', kind: 'receipt', amount: '₹2,500', approval: 'pending' }],
      }),
    ).toEqual({
      type: 'table',
      title: 'Tally vouchers · synced 28 Nov 2026',
      columns: ['Date', 'Voucher', 'Party', 'Kind', 'Amount', 'Approval'],
      rows: [['20 Oct 2026', 'R-9', 'Acme', 'Receipt', '₹2,500', 'Pending']],
      numeric: [4],
    });
    expect(connectorFinanceBlock('listZohoContacts', { organisation: 'SBC Books', count: 1, top: [{ name: 'Beta LLP', status: 'active', gstTreatment: 'business_gst', gstin: 'XXXXXXXXXXXF1Z5' }] })).toMatchObject({
      type: 'table',
      rows: [['Beta LLP', 'Active', 'Business gst', 'XXXXXXXXXXXF1Z5']],
    });
    expect(
      connectorFinanceBlock('listZohoPayroll', {
        company: 'Acme',
        employees: { count: 2, active: 1 },
        payRuns: { count: 1, top: [{ periodFrom: '2026-10-01', periodTo: '2026-10-31', payDate: '2026-10-31', status: 'paid', type: 'regular' }] },
      }),
    ).toMatchObject({ title: 'Zoho Payroll · Acme · 2 employees, 1 active', rows: [['1 Oct 2026 to 31 Oct 2026', '31 Oct 2026', 'Paid', 'Regular']] });
  });

  it('draws nothing for an error result, an empty list or another tool', () => {
    expect(connectorFinanceBlock('listZohoInvoices', { error: 'not_connected', message: 'Zoho is not connected.' })).toBeNull();
    expect(connectorFinanceBlock('getTallyLedgers', { error: 'no_sync' })).toBeNull();
    expect(connectorFinanceBlock('listTallyVouchers', { top: [] })).toBeNull();
    expect(connectorFinanceBlock('listTasks', zohoInvoices)).toBeNull();
  });
});
