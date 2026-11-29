import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';

const listMySheets = vi.fn();
const getManagerSheet = vi.fn();
const listEmailLog = vi.fn();
vi.mock('@/db/repositories/receivables', () => ({
  listMySheets: (...a: unknown[]) => listMySheets(...a),
  getManagerSheet: (...a: unknown[]) => getManagerSheet(...a),
  listEmailLog: (...a: unknown[]) => listEmailLog(...a),
}));

const { RECEIVABLES_TOOLS, formatInr, outstandingByClient } = await import('./receivables');

const manager: AuthContext = { userId: 'm1', email: 'm@x.test', name: 'Manager', role: 'manager' };
const client: AuthContext = { userId: 'c1', email: 'c@x.test', name: 'Client', role: 'client' };
// 29 Nov 2026, 09:30 IST.
const data = { engagements: [], filings: [], now: new Date('2026-11-29T04:00:00Z') };

let seq = 0;
function inv(over: Record<string, unknown>) {
  seq += 1;
  return {
    id: `inv-${seq}`,
    invoiceMonth: '2026-10-01',
    clientName: 'Duravant',
    invoiceNo: `SC/${seq}`,
    partnerId: null,
    dueDate: '2026-11-20',
    amountInr: 1000,
    status: 'open',
    paidOn: null,
    paidAmount: null,
    paidVia: null,
    partPaid: 0,
    remindersPausedUntil: null,
    disputed: false,
    promisedOn: null,
    noteCount: 0,
    ...over,
  };
}

const SHEET = { id: 's1', name: 'Summit', clientOrgName: 'Summit LLP', managerUserId: 'm1', requireKey: false, publishedVersionId: null };

beforeEach(() => {
  vi.clearAllMocks();
  seq = 0;
  listMySheets.mockResolvedValue([SHEET]);
});

describe('receivables tools: access', () => {
  it('gives a client nothing and never reaches the repository', async () => {
    for (const tool of Object.values(RECEIVABLES_TOOLS)) {
      expect(await tool.run({ ctx: client, data }, {})).toEqual({ error: 'not_available' });
    }
    expect(listMySheets).not.toHaveBeenCalled();
    expect(getManagerSheet).not.toHaveBeenCalled();
    expect(listEmailLog).not.toHaveBeenCalled();
  });

  it('answers not_available when the repository refuses', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    listMySheets.mockRejectedValue(new Error('not_found'));
    expect(await RECEIVABLES_TOOLS.listReceivablesOutstanding.run({ ctx: manager, data }, {})).toEqual({ error: 'not_available' });
    expect(await RECEIVABLES_TOOLS.listReceivablesFollowUps.run({ ctx: manager, data }, {})).toEqual({ error: 'not_available' });
    warn.mockRestore();
  });

  it('reads only the sheets the repository gives the caller, with the caller context', async () => {
    listMySheets.mockResolvedValue([]);
    const out = (await RECEIVABLES_TOOLS.listReceivablesOutstanding.run({ ctx: manager, data }, {})) as { count: number; sheets: number };
    expect(out).toMatchObject({ count: 0, sheets: 0 });
    expect(listMySheets).toHaveBeenCalledWith(manager);
    expect(getManagerSheet).not.toHaveBeenCalled();
  });
});

describe('listReceivablesOutstanding', () => {
  it('groups open invoices per client into ageing buckets and leaves disputed ones out', async () => {
    getManagerSheet.mockResolvedValue({
      sheet: SHEET,
      invoices: [
        inv({ dueDate: '2026-12-10', amountInr: 500 }), // not due
        inv({ dueDate: '2026-11-20', amountInr: 1000 }), // 9 days
        inv({ dueDate: '2026-08-01', amountInr: 2000 }), // 120 days
        inv({ dueDate: '2026-08-01', amountInr: 9999, disputed: true }),
        inv({ clientName: 'Acme', dueDate: '2026-11-29', amountInr: 300 }), // due today: 0-30, not overdue
        inv({ clientName: 'Acme', status: 'received', paidOn: '2026-11-01', amountInr: 7000 }),
      ],
    });
    const out = (await RECEIVABLES_TOOLS.listReceivablesOutstanding.run({ ctx: manager, data }, {})) as {
      count: number;
      top: Array<{ client: string; openInr: number; overdueInr: number; oldestDaysOverdue: number; disputedCount: number; open: string }>;
      totals: { openInr: number; overdueInr: number; buckets: Array<{ bucket: string; inr: number }> };
    };
    expect(getManagerSheet).toHaveBeenCalledWith(manager, 's1');
    expect(out.count).toBe(2);
    expect(out.top[0]).toMatchObject({ client: 'Duravant', openInr: 3500, overdueInr: 3000, oldestDaysOverdue: 120, disputedCount: 1, open: '₹3,500' });
    expect(out.top[1]).toMatchObject({ client: 'Acme', openInr: 300, overdueInr: 0, oldestDaysOverdue: 0 });
    expect(out.totals.openInr).toBe(3800);
    expect(out.totals.overdueInr).toBe(3000);
    expect(Object.fromEntries(out.totals.buckets.map((b) => [b.bucket, b.inr]))).toEqual({ not_due: 500, '0-30': 1300, '31-60': 0, '61-90': 0, '90+': 2000 });
  });

  it('narrows to a client by part of its name', async () => {
    getManagerSheet.mockResolvedValue({ sheet: SHEET, invoices: [inv({}), inv({ clientName: 'Acme India' })] });
    const out = (await RECEIVABLES_TOOLS.listReceivablesOutstanding.run({ ctx: manager, data }, { client: 'acme' })) as { top: Array<{ client: string }> };
    expect(out.top.map((r) => r.client)).toEqual(['Acme India']);
  });

  it('narrows to a sheet by name before reading it', async () => {
    listMySheets.mockResolvedValue([SHEET, { ...SHEET, id: 's2', name: 'Other', clientOrgName: 'Other Co' }]);
    getManagerSheet.mockResolvedValue({ sheet: SHEET, invoices: [] });
    await RECEIVABLES_TOOLS.listReceivablesOutstanding.run({ ctx: manager, data }, { sheet: 'summit' });
    expect(getManagerSheet).toHaveBeenCalledTimes(1);
    expect(getManagerSheet).toHaveBeenCalledWith(manager, 's1');
  });
});

describe('listOverdueInvoices and listRecentReceipts', () => {
  it('lists open undisputed invoices past due, most overdue first', async () => {
    getManagerSheet.mockResolvedValue({
      sheet: SHEET,
      invoices: [inv({ dueDate: '2026-11-20' }), inv({ dueDate: '2026-09-01', promisedOn: '2026-12-01' }), inv({ dueDate: '2026-11-29' }), inv({ dueDate: '2026-01-01', disputed: true })],
    });
    const out = (await RECEIVABLES_TOOLS.listOverdueInvoices.run({ ctx: manager, data }, {})) as { count: number; total: string; top: Array<{ daysOverdue: number; promisedOn: string | null }> };
    expect(out.count).toBe(2);
    expect(out.total).toBe('₹2,000');
    expect(out.top.map((r) => r.daysOverdue)).toEqual([89, 9]);
    expect(out.top[0].promisedOn).toBe('2026-12-01');
  });

  it('lists receipts of the window, newest first', async () => {
    getManagerSheet.mockResolvedValue({
      sheet: SHEET,
      invoices: [
        inv({ status: 'received', paidOn: '2026-11-25', paidAmount: 1200, paidVia: 'neft' }),
        inv({ status: 'received', paidOn: '2026-11-10', amountInr: 800 }),
        inv({ status: 'received', paidOn: '2026-09-01' }),
      ],
    });
    const out = (await RECEIVABLES_TOOLS.listRecentReceipts.run({ ctx: manager, data }, {})) as { count: number; total: string; top: Array<{ paidOn: string; paid: string }> };
    expect(out.count).toBe(2);
    expect(out.total).toBe('₹2,000');
    expect(out.top.map((r) => r.paidOn)).toEqual(['2026-11-25', '2026-11-10']);
  });
});

describe('listReceivablesFollowUps', () => {
  it('merges the email logs newest first and carries no addresses', async () => {
    listEmailLog.mockResolvedValue([
      { id: 'e1', kind: 'rollup', recipientName: 'Sandeep', to: ['s@x.test'], cc: [], subject: 'Open invoices', senderName: 'M', status: 'sent', error: null, whatsappStatus: null, createdAt: '2026-11-20T05:00:00Z', sentAt: '2026-11-20T05:01:00Z', invoiceCount: 3 },
      { id: 'e2', kind: 'collections', recipientName: 'Priya', to: ['p@x.test'], cc: [], subject: 'Reminder', senderName: 'M', status: 'failed', error: 'x', whatsappStatus: null, createdAt: '2026-11-25T05:00:00Z', sentAt: null },
    ]);
    const out = (await RECEIVABLES_TOOLS.listReceivablesFollowUps.run({ ctx: manager, data }, {})) as { count: number; top: Array<Record<string, unknown>> };
    expect(listEmailLog).toHaveBeenCalledWith(manager, 's1', 50);
    expect(out.top.map((r) => r.id)).toEqual(['e2', 'e1']);
    expect(JSON.stringify(out)).not.toContain('@x.test');
  });
});

describe('helpers', () => {
  it('formats rupees in the Indian grouping', () => {
    expect(formatInr(1234567.4)).toBe('₹12,34,567');
    expect(formatInr(-500)).toBe('−₹500');
  });

  it('keeps one row per client per sheet', () => {
    const sheets = [
      { sheetId: 'a', sheetName: 'A', invoices: [inv({})] as never[] },
      { sheetId: 'b', sheetName: 'B', invoices: [inv({})] as never[] },
    ];
    expect(outstandingByClient(sheets, '2026-11-29').rows).toHaveLength(2);
  });
});
