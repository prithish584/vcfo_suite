import { describe, expect, it } from 'vitest';
import { blocksFromOpsToolResult, OPS_ROW_ADAPTERS, OPS_TOOL_TEMPLATES } from './from-connectors-ops';

const outstanding = {
  asOf: '2026-11-29',
  sheets: 1,
  count: 2,
  top: [
    { client: 'Duravant', sheet: 'Summit', openCount: 3, openInr: 3500, open: '₹3,500', overdueInr: 3000, overdue: '₹3,000', oldestDaysOverdue: 120, disputedCount: 1, buckets: [] },
    { client: 'Acme', sheet: 'Summit', openCount: 1, openInr: 300, open: '₹300', overdueInr: 0, overdue: '₹0', oldestDaysOverdue: 0, disputedCount: 0, buckets: [] },
  ],
  totals: {
    openCount: 4,
    openInr: 3800,
    open: '₹3,800',
    overdueInr: 3000,
    overdue: '₹3,000',
    buckets: [
      { bucket: 'not_due', label: 'Not yet due', count: 1, inr: 500, amount: '₹500' },
      { bucket: '0-30', label: '0–30 days', count: 2, inr: 1300, amount: '₹1,300' },
      { bucket: '90+', label: 'Over 90 days', count: 1, inr: 2000, amount: '₹2,000' },
    ],
  },
};

describe('blocksFromOpsToolResult', () => {
  it('draws outstanding as a ledger with ageing bars and a total', () => {
    const [block] = blocksFromOpsToolResult('listReceivablesOutstanding', {}, outstanding, 'admin')!;
    expect(block).toMatchObject({
      type: 'ledger',
      rows: [
        { label: 'Duravant', amount: '₹3,500', tone: 'bad' },
        { label: 'Acme', amount: '₹300', tone: 'ok', sub: 'Nothing overdue' },
      ],
      total: { label: 'Total open', amount: '₹3,800' },
    });
    expect(block.type === 'ledger' && block.buckets?.map((b) => b.value)).toEqual([500, 1300, 2000]);
    expect(block.type === 'ledger' && block.rows[0].sub).toContain('1 disputed');
  });

  it('draws receipts as a ledger', () => {
    const [block] = blocksFromOpsToolResult(
      'listRecentReceipts',
      {},
      { from: '2026-10-30', to: '2026-11-29', count: 1, total: '₹1,200', top: [{ id: 'i1', client: 'Acme', invoiceNo: 'SC/1', paidOn: '2026-11-25', paid: '₹1,200', paidVia: 'neft' }] },
      'admin',
    )!;
    expect(block).toMatchObject({ type: 'ledger', title: 'Received since 30 Oct 2026', rows: [{ label: 'Acme · SC/1', amount: '₹1,200' }], total: { amount: '₹1,200' } });
  });

  it('draws overdue invoices as records with the invoice id', () => {
    const [block] = blocksFromOpsToolResult(
      'listOverdueInvoices',
      {},
      { count: 3, total: '₹2,000', top: [{ id: 'inv-1', client: 'Acme', invoiceNo: 'SC/1', dueDate: '2026-09-01', daysOverdue: 89, amount: '₹1,000', promisedOn: '2026-12-01', remindersPaused: false }] },
      'admin',
    )!;
    expect(block).toMatchObject({ type: 'records', title: 'Overdue invoices', total: 3, items: [{ id: 'inv-1', title: 'Acme · SC/1', due: '1 Sep 2026', tone: 'bad' }] });
    expect(block.type === 'records' && block.items[0].sub).toContain('promised 1 Dec 2026');
  });

  it('draws one meeting as a checklist and minutes due as records with links', () => {
    const [meeting] = blocksFromOpsToolResult(
      'getBoardMeeting',
      {},
      { meeting: 'Board 2', company: 'Acme', progress: [{ step: 'Notice drafted', state: 'done' }, { step: 'Notice sent', state: 'now', note: 'On 3 Nov' }] },
      'admin',
    )!;
    expect(meeting).toMatchObject({ type: 'checklist', title: 'Board 2 · Acme', items: [{ label: 'Notice drafted', state: 'done' }, { label: 'Notice sent', state: 'now', note: 'On 3 Nov' }] });
    const [minutes] = blocksFromOpsToolResult(
      'listBoardMinutesDue',
      {},
      { count: 1, top: [{ id: 'm1', engagementId: 'acme', company: 'Acme', meeting: 'Board 1', date: '2026-10-01', momDue: '2026-10-31', minutes: 'Not uploaded', overdue: true, href: '/app/lead/compliances/obligations/meetings/m1' }] },
      'admin',
    )!;
    expect(minutes).toMatchObject({ type: 'records', items: [{ id: 'm1', status: 'Overdue', tone: 'bad', href: '/app/lead/compliances/obligations/meetings/m1' }] });
  });

  it('draws nothing for a client, an error, an empty list or another tool', () => {
    expect(blocksFromOpsToolResult('listReceivablesOutstanding', {}, outstanding, 'client')).toBeNull();
    expect(blocksFromOpsToolResult('listOverdueInvoices', {}, { error: 'not_available' }, 'admin')).toBeNull();
    expect(blocksFromOpsToolResult('listOverdueInvoices', {}, { count: 0, top: [] }, 'admin')).toBeNull();
    expect(blocksFromOpsToolResult('listTasks', {}, { count: 1, top: [{ title: 'x' }] }, 'admin')).toBeNull();
  });

  it('drops a link that is not an in-app path', () => {
    const [block] = blocksFromOpsToolResult(
      'listBoardResolutionsPending',
      {},
      { count: 1, top: [{ id: 'r1', title: 'Open bank account', status: 'Draft', signed: '0 of 2', href: 'https://evil.test' }] },
      'admin',
    )!;
    expect(block.type === 'records' && block.items[0].href).toBeUndefined();
  });

  it('has an adapter or a ledger builder for every mapped tool', () => {
    for (const [tool, type] of Object.entries(OPS_TOOL_TEMPLATES)) {
      expect(type === 'ledger' || tool in OPS_ROW_ADAPTERS).toBe(true);
    }
  });
});
