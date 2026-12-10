import { createElement } from 'react';
import { date, money, type DocCells, type DocColumn } from '@/lib/doc-kit';
import { ListDoc, renderDocPdf, type ListSection } from '@/lib/doc-kit/pdf';
import { foreignAmountHeader } from './currencies';
import { daysOverdue, monthBlocks, receivablesKpis, ROW_STATUS_LABEL, rowStatus, shownAmount } from './doc-model';
import type { SnapshotRow } from './model';
import { foreignAmountOf, isForeignRow, isOpen, sumInr } from './summary';

/**
 * RECEIVABLES PDF — the receivables sheet as an A4 document on the SBC document kit: four KPI
 * tiles (Total open, Overdue, Due this week, Received this month), then one table per invoice month
 * as in the email, with the month's open total. Foreign-currency rows add Currency and the foreign
 * amount, and the page turns landscape.
 */

export type ReceivablesPdfOptions = { client?: string };

function columnsFor(foreign: boolean, fcCodes: string[]): DocColumn[] {
  return [
    { key: 'client', label: 'Client', width: 2.2 },
    { key: 'invoiceNo', label: 'Invoice no.', width: 1.3 },
    { key: 'due', label: 'Due date', width: 1.2, kind: 'date' },
    ...(foreign
      ? ([
          { key: 'currency', label: 'Currency', width: 0.9 },
          { key: 'fc', label: foreignAmountHeader(fcCodes), width: 1.3, kind: 'number' },
        ] as DocColumn[])
      : []),
    { key: 'amount', label: 'Amount', width: 1.4, kind: 'money' },
    { key: 'days', label: 'Days overdue', width: 1, kind: 'number' },
    { key: 'status', label: 'Status', width: 1.1, kind: 'status' },
  ];
}

function cellsFor(r: SnapshotRow, today: string, foreign: boolean): DocCells {
  return {
    client: r.clientName,
    invoiceNo: r.invoiceNo ?? '',
    due: r.dueDate,
    ...(foreign ? { currency: isForeignRow(r) ? (r.currency ?? '').toUpperCase() : 'INR', fc: foreignAmountOf(r) } : {}),
    amount: shownAmount(r),
    days: daysOverdue(r, today),
    status: ROW_STATUS_LABEL[rowStatus(r, today)],
  };
}

export function receivablesSections(rows: SnapshotRow[], today: string): ListSection[] {
  const foreign = rows.some(isForeignRow);
  const columns = columnsFor(foreign, rows.filter(isForeignRow).map((r) => r.currency));
  return monthBlocks(rows, today).map((b) => ({
    title: b.title,
    note: `${b.rows.length} invoice${b.rows.length === 1 ? '' : 's'}`,
    columns,
    rows: b.rows.map((r) => cellsFor(r, today, foreign)),
    totals: { client: `${b.short}- Receivables (open)`, amount: b.openInr },
  }));
}

export async function receivablesPdf(rows: SnapshotRow[], today: string, options: ReceivablesPdfOptions = {}): Promise<Uint8Array> {
  const sections = receivablesSections(rows, today);
  const totalOpen = sumInr(rows.filter(isOpen));
  const doc = createElement(ListDoc, {
    meta: { title: 'Receivables', client: options.client, period: { label: date(today), lines: [`As of ${date(today)}`, 'Currency: INR (₹)'] } },
    kpis: receivablesKpis(rows, today),
    sections: sections.length ? sections : [{ title: 'Receivables', columns: columnsFor(false, []), rows: [], emptyText: 'Nothing is open.' }],
    notes: [`Total receivables: ${money(totalOpen)}. Received rows are the payments of the last 7 days.`],
    orientation: rows.some(isForeignRow) ? 'landscape' : 'portrait',
  });
  return new Uint8Array(await renderDocPdf(doc));
}
