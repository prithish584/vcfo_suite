import { CSV_MIME, date, toCsv } from '@/lib/doc-kit';
import { monthLong } from '@/lib/receivables/dates';
import { standardNameFromFile } from '@/lib/files/download-name';
import type { Partner, SheetInvoice } from '@/lib/receivables/model';
import { statusText } from '../../format';

/**
 * Export selected (Phase 10): the picked rows of the draft as a CSV that Excel opens (the kit's toCsv: UTF-8 with
 * a byte-order mark, dates as `02-Nov-2026`, amounts as plain numbers).
 */

const HEAD = ['Client', 'Invoice no.', 'Client partner', 'Invoice month', 'Due date', 'Currency', 'Foreign amount', 'Booked rate', 'Amount INR', 'Status', 'Paid on', 'Paid INR'];

export function invoicesCsv(rows: SheetInvoice[], partners: Pick<Partner, 'id' | 'name'>[], today: string): string {
  const names = new Map(partners.map((p) => [p.id, p.name]));
  return toCsv(
    HEAD,
    rows.map((r) => [
      r.clientName,
      r.invoiceNo,
      r.partnerId ? (names.get(r.partnerId) ?? '') : '',
      monthLong(r.invoiceMonth),
      date(r.dueDate),
      r.currency ?? 'INR',
      r.fcAmount ?? '',
      r.fxRate ?? '',
      r.amountInr,
      statusText(r, today).text,
      r.paidOn ? date(r.paidOn) : '',
      r.paidAmount ?? '',
    ]),
  );
}

/** Hands the CSV to the browser as a download. */
export function downloadCsv(name: string, csv: string): void {
  const blob = new Blob([csv], { type: CSV_MIME });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = standardNameFromFile(name);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
