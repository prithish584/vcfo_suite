import { describe, expect, it } from 'vitest';
import type { SheetInvoice } from '@/lib/receivables/model';
import { invoicesCsv } from './export-csv';

const row = { id: 'a', invoiceMonth: '2026-09-01', clientName: 'Kapoor & Sons, Delhi', invoiceNo: 'SC/09/03', partnerId: 'p1', dueDate: '2026-10-16', amountInr: 6456984.5, status: 'open', paidOn: null, paidAmount: null, paidVia: null, partPaid: 0, remindersPausedUntil: null, pauseReason: null } as unknown as SheetInvoice;

describe('invoicesCsv', () => {
  const csv = invoicesCsv([row], [{ id: 'p1', name: 'Yash Babbar' }], '2026-11-03');
  it('starts with the byte-order mark and ends each line with CRLF', () => {
    expect(csv.startsWith('﻿Client,Invoice no.')).toBe(true);
    expect(csv.endsWith('\r\n')).toBe(true);
  });
  it('quotes commas, writes dd-MMM-yyyy dates and plain amounts', () => {
    const line = csv.split('\r\n')[1];
    expect(line.startsWith('"Kapoor & Sons, Delhi",SC/09/03,Yash Babbar,September 2026,16-Oct-2026,INR')).toBe(true);
    expect(line).toContain('6456984.5');
  });
});
