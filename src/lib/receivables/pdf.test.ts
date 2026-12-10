// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { receivablesKpis, rowStatus } from './doc-model';
import type { SnapshotRow } from './model';
import { receivablesPdf, receivablesSections } from './pdf';
import { buildStatement } from './statement';
import { statementPdf } from './statement-pdf';

const base = { partnerId: null, partnerSlug: 'yash', partnerName: 'Yash Babbar', paidOn: null, paidAmount: null, paidVia: null, partPaid: 0, remindersPausedUntil: null, pauseReason: null, status: 'open' as const };
const rows: SnapshotRow[] = [
  { ...base, id: 'a', invoiceMonth: '2026-09-01', clientName: 'Duravant', invoiceNo: 'SC/09/03', dueDate: '2026-10-16', amountInr: 6456984 },
  { ...base, id: 'b', invoiceMonth: '2026-09-01', clientName: 'Bupa', invoiceNo: 'SC/09/04', dueDate: '2026-11-03', amountInr: 100000 },
  { ...base, id: 'c', invoiceMonth: '2026-10-01', clientName: 'Emburse', invoiceNo: 'SC/10/01', dueDate: '2026-11-08', amountInr: 50000 },
  { ...base, id: 'd', invoiceMonth: '2026-10-01', clientName: 'Paid Co', invoiceNo: 'SC/10/02', dueDate: '2026-10-30', amountInr: 70000, status: 'received', paidOn: '2026-11-01', paidAmount: 70000 },
];
const TODAY = '2026-11-03';
const isPdf = (b: Uint8Array) => Buffer.from(b.slice(0, 5)).toString() === '%PDF-';

describe('receivables document model', () => {
  it('names the status of each row for the kit status map', () => {
    expect(rows.map((r) => rowStatus(r, TODAY))).toEqual(['overdue', 'due-today', 'due-later', 'received']);
  });
  it('makes the four KPI tiles', () => {
    const k = receivablesKpis(rows, TODAY);
    expect(k.map((t) => t.label)).toEqual(['Total open', 'Overdue', 'Due this week', 'Received this month']);
    expect(k.map((t) => t.value)).toEqual(['₹66,06,984', '₹64,56,984', '₹1,50,000', '₹70,000']);
  });
  it('makes one section per invoice month with the open total', () => {
    const s = receivablesSections(rows, TODAY);
    expect(s.map((x) => x.title)).toEqual(['September-26 Receivables', 'October-26 Receivables']);
    expect(s[0].totals?.amount).toBe(6556984);
    expect(s[1].rows?.map((r) => r.status)).toEqual(['Received', 'Due later']);
  });
});

describe('receivablesPdf', () => {
  it('renders a PDF', async () => {
    expect(isPdf(await receivablesPdf(rows, TODAY, { client: 'Demo Summit' }))).toBe(true);
  });
  it('renders when nothing is open, and with a foreign row', async () => {
    expect(isPdf(await receivablesPdf([], TODAY))).toBe(true);
    const fx = [...rows, { ...base, id: 'e', invoiceMonth: '2026-10-01', clientName: 'Vena US', invoiceNo: 'X', dueDate: '2026-11-20', amountInr: 999000, currency: 'USD', fcAmount: 12000, fxRate: 83.25 }];
    expect(isPdf(await receivablesPdf(fx, TODAY))).toBe(true);
  });
});

describe('statementPdf', () => {
  it('renders the statement with party box and balance', async () => {
    const st = buildStatement(
      [
        { id: 'a', clientName: 'Duravant', invoiceNo: 'SC/1', invoiceMonth: '2026-08-01', dueDate: '2026-08-20', amountInr: 500, status: 'open', paidOn: null, paidAmount: null, partPaid: 0 },
        { id: 'b', clientName: 'Duravant', invoiceNo: 'SC/2', invoiceMonth: '2026-09-01', dueDate: '2026-09-20', amountInr: 300, status: 'received', paidOn: '2026-09-15', paidAmount: 290, partPaid: 0 },
      ],
      { client: 'Duravant', from: '2026-09-01', to: '2026-09-30' },
    );
    expect(isPdf(await statementPdf(st, 'Demo Summit', { address: 'Pune' }))).toBe(true);
    expect(isPdf(await statementPdf({ ...st, client: null }, 'Demo Summit'))).toBe(true);
  });
});
