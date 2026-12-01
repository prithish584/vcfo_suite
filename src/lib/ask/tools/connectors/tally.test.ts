import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';

const listLastTallySyncs = vi.fn();
vi.mock('@/db/repositories/receivables/tally-ask', () => ({ listLastTallySyncs: (...a: unknown[]) => listLastTallySyncs(...a) }));

const { TALLY_TOOLS } = await import('./tally');

const ctx: AuthContext = { userId: 'm1', email: 'm@x.test', name: 'Manager', role: 'manager' };
const data = { engagements: [], filings: [], now: new Date('2026-11-29T06:00:00Z') } as never;

const row = (over: Record<string, unknown>) => ({
  kind: 'new',
  status: 'pending',
  invoiceNo: 'S-1',
  invoiceDate: '2026-10-05',
  dueDate: '2026-11-04',
  party: 'Acme Private Limited',
  gstin: '29ABCDE1234F1Z5',
  amountInr: 1000,
  receivedOn: null,
  receiptNo: null,
  ...over,
});

const sales = {
  sheetId: 's1',
  sheetName: 'Summit',
  clientOrgName: 'Summit Group',
  tallyCompany: 'Summit Pvt Ltd',
  kind: 'sales',
  from: '2026-09-01',
  to: '2026-10-31',
  syncedAt: '2026-11-28T12:00:00.000Z',
  vouchersRead: 3,
  truncated: false,
  rows: [row({}), row({ invoiceNo: 'S-2', invoiceDate: '2026-09-12', amountInr: 2500 }), row({ invoiceNo: 'S-3', party: 'Beta LLP', amountInr: 400, gstin: null })],
};
const receipts = {
  ...sales,
  kind: 'receipts',
  syncedAt: '2026-11-27T12:00:00.000Z',
  vouchersRead: 1,
  rows: [row({ kind: 'receipt', invoiceNo: 'S-2', receiptNo: 'R-9', receivedOn: '2026-10-20', amountInr: 2500 })],
};

beforeEach(() => vi.clearAllMocks());

describe('getTallyLedgers', () => {
  it('adds up sales and receipts per party from the last syncs, with the sync date and months', async () => {
    listLastTallySyncs.mockResolvedValue([sales, receipts]);
    const out = (await TALLY_TOOLS.getTallyLedgers!.run({ ctx, data }, { sheet: 'summit' })) as Record<string, unknown>;
    expect(listLastTallySyncs).toHaveBeenCalledWith(ctx, { sheet: 'summit', kind: null });
    expect(out.syncedAt).toBe('2026-11-28T12:00:00.000Z');
    expect(out.totals).toMatchObject({ salesValue: 3900, receiptsValue: 2500 });
    const top = out.top as Array<Record<string, unknown>>;
    expect(top[0]).toMatchObject({ party: 'Acme Private Limited', salesValue: 3500, receiptsValue: 2500, vouchers: 3 });
    expect(String(top[0]!.gstin)).not.toContain('ABCDE1234F');
    expect((out.salesByMonth as Array<{ label: string; value: number }>).map((m) => [m.label, m.value])).toEqual([
      ['Sep 2026', 2500],
      ['Oct 2026', 1400],
    ]);
  });

  it('narrows to one party', async () => {
    listLastTallySyncs.mockResolvedValue([sales]);
    const out = (await TALLY_TOOLS.getTallyLedgers!.run({ ctx, data }, { party: 'beta' })) as { count: number };
    expect(out.count).toBe(1);
  });

  it('says when no sync has finished, and when the read is refused', async () => {
    listLastTallySyncs.mockResolvedValue([]);
    expect(await TALLY_TOOLS.getTallyLedgers!.run({ ctx, data }, {})).toMatchObject({ error: 'no_sync' });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    listLastTallySyncs.mockRejectedValue(new Error('nope'));
    expect(await TALLY_TOOLS.getTallyLedgers!.run({ ctx, data }, {})).toEqual({ error: 'not_available' });
    warn.mockRestore();
  });
});

describe('listTallyVouchers', () => {
  it('lists vouchers newest first with their kind, approval state and masked GSTIN', async () => {
    listLastTallySyncs.mockResolvedValue([sales, receipts]);
    const out = (await TALLY_TOOLS.listTallyVouchers!.run({ ctx, data }, { limit: 3 })) as Record<string, unknown>;
    const top = out.top as Array<Record<string, unknown>>;
    expect(out.count).toBe(4);
    expect(top.map((v) => [v.kind, v.voucherNo, v.date])).toEqual([
      ['receipt', 'R-9', '2026-10-20'],
      ['sales', 'S-1', '2026-10-05'],
      ['sales', 'S-3', '2026-10-05'],
    ]);
    expect(top[0]!.against).toBe('S-2');
    expect(out.totals).toMatchObject({ sales: '₹3,900', receipts: '₹2,500' });
    expect(String(top[1]!.gstin)).toBe('XXXXXXXXXXXF1Z5');
  });

  it('passes the kind to the repository', async () => {
    listLastTallySyncs.mockResolvedValue([receipts]);
    await TALLY_TOOLS.listTallyVouchers!.run({ ctx, data }, { kind: 'receipts' });
    expect(listLastTallySyncs).toHaveBeenCalledWith(ctx, { sheet: null, kind: 'receipts' });
  });
});

describe('getTallyOutstanding (ask-general 4.8, C4: from the synced vouchers)', () => {
  it('nets receipts against their invoices and ages what is still owed as of today', async () => {
    listLastTallySyncs.mockResolvedValue([sales, receipts]);
    const out = (await TALLY_TOOLS.getTallyOutstanding!.run({ ctx, data }, { sheet: 'summit' })) as Record<string, unknown>;
    expect(listLastTallySyncs).toHaveBeenCalledWith(ctx, { sheet: 'summit', kind: null });
    expect(out.syncedAt).toBe('2026-11-28T12:00:00.000Z');
    expect(out.asOf).toBe('2026-11-29');
    expect(String(out.basis)).toMatch(/not the Tally closing balance/);
    // S-2 (2,500) was paid by R-9; S-1 (1,000) and S-3 (400) are open and 25 days past their 4 Nov due date.
    expect(out.totals).toMatchObject({ outstandingValue: 1400, overdueValue: 1400, unmatchedReceiptsValue: 0, outstanding: '₹1,400' });
    expect((out.ageing as Array<{ label: string; value: number; invoices: number }>).map((a) => [a.label, a.value, a.invoices])).toEqual([
      ['Not yet due', 0, 0],
      ['1 to 30 days overdue', 1400, 2],
      ['31 to 60 days overdue', 0, 0],
      ['61 to 90 days overdue', 0, 0],
      ['Over 90 days overdue', 0, 0],
    ]);
    expect((out.parties as Array<Record<string, unknown>>).map((p) => [p.party, p.outstandingValue, p.oldestDaysOverdue])).toEqual([
      ['Acme Private Limited', 1000, 25],
      ['Beta LLP', 400, 25],
    ]);
    expect((out.overdueInvoices as Array<Record<string, unknown>>).map((o) => [o.invoiceNo, o.daysOverdue, o.balanceValue])).toEqual([
      ['S-1', 25, 1000],
      ['S-3', 25, 400],
    ]);
    expect(JSON.stringify(out)).not.toContain('ABCDE1234F');
  });

  it('keeps a part payment open, a not-yet-due invoice out of overdue, and lists a receipt with no synced invoice apart', async () => {
    listLastTallySyncs.mockResolvedValue([
      { ...sales, rows: [row({ invoiceNo: 'S-7', dueDate: '2026-12-15', amountInr: 5000 }), row({ invoiceNo: 'S-8', dueDate: '2026-07-01', amountInr: 800 })] },
      {
        ...receipts,
        rows: [
          row({ kind: 'receipt', invoiceNo: 'S-7', receiptNo: 'R-1', receivedOn: '2026-11-20', amountInr: 2000 }),
          row({ kind: 'receipt', invoiceNo: 'OLD-1', receiptNo: 'R-2', receivedOn: '2026-11-21', amountInr: 300, party: 'Gamma Ltd' }),
        ],
      },
    ]);
    const out = (await TALLY_TOOLS.getTallyOutstanding!.run({ ctx, data }, {})) as Record<string, unknown>;
    expect(out.totals).toMatchObject({ outstandingValue: 3800, overdueValue: 800, unmatchedReceiptsValue: 300 });
    const ageing = Object.fromEntries((out.ageing as Array<{ label: string; value: number }>).map((a) => [a.label, a.value]));
    expect(ageing['Not yet due']).toBe(3000);
    expect(ageing['Over 90 days overdue']).toBe(800);
    expect(out.unmatchedReceipts).toEqual([{ party: 'Gamma Ltd', amount: '₹300', value: 300 }]);
  });

  it('narrows to one party, and says when no sync has finished', async () => {
    listLastTallySyncs.mockResolvedValue([sales, receipts]);
    const out = (await TALLY_TOOLS.getTallyOutstanding!.run({ ctx, data }, { party: 'beta' })) as Record<string, unknown>;
    expect(out.count).toBe(1);
    expect(out.totals).toMatchObject({ outstandingValue: 400 });
    listLastTallySyncs.mockResolvedValue([]);
    expect(await TALLY_TOOLS.getTallyOutstanding!.run({ ctx, data }, {})).toMatchObject({ error: 'no_sync' });
  });
});
