import { createElement } from 'react';
import { date, money, type DocCells, type DocColumn, type KeyValueItem } from '@/lib/doc-kit';
import { renderDocPdf, StatementDoc } from '@/lib/doc-kit/pdf';
import type { Statement, StatementLine } from './statement';

/**
 * RECEIVABLES STATEMENT PDF — the statement of account as an A4 document on the SBC document kit:
 * the party box (client, organisation, address when known, period, the four balances), the ledger
 * table with a total row, and the closing balance call-out.
 */

export type StatementPdfOptions = {
  /** The client's address, when the caller knows it. */
  address?: string | null;
};

function columnsFor(allClients: boolean): DocColumn[] {
  return [
    { key: 'invoiceDate', label: 'Invoice date', width: 1.4, kind: 'date' },
    ...(allClients ? ([{ key: 'client', label: 'Client', width: 1.8 }] as DocColumn[]) : []),
    { key: 'invoiceNo', label: 'Invoice no.', width: 1.2 },
    { key: 'due', label: 'Due date', width: 1.3, kind: 'date' },
    { key: 'amount', label: 'Amount', width: 1.4, kind: 'money' },
    { key: 'receivedOn', label: 'Received on', width: 1.3, kind: 'date' },
    { key: 'received', label: 'Received', width: 1.4, kind: 'money' },
    { key: 'closing', label: 'Closing', width: 1.5, kind: 'money' },
  ];
}

function rowOf(l: StatementLine): DocCells {
  return {
    invoiceDate: l.invoiceDate,
    client: l.kind === 'opening' ? `${l.clientName} (brought forward)` : l.clientName,
    invoiceNo: l.invoiceNo ?? '',
    due: l.dueDate,
    amount: l.amountInr,
    receivedOn: l.receivedOn ?? '',
    received: l.receivedInr || null,
    closing: l.closingInr || null,
  };
}

function partyItems(st: Statement, orgName: string, address: string | null | undefined): KeyValueItem[] {
  return [
    { label: 'Client', value: st.client ?? 'All clients' },
    { label: 'Organisation', value: orgName },
    ...(address ? [{ label: 'Address', value: address }] : []),
    { label: 'Period', value: `${date(st.from)} to ${date(st.to)}` },
    { label: `Opening balance on ${date(st.from)}`, value: money(st.opening.inr) },
    { label: 'Invoiced in the period', value: money(st.invoiced.inr) },
    { label: 'Received in the period', value: money(st.received.inr) },
    { label: `Closing balance on ${date(st.to)}`, value: money(st.closing.inr) },
  ];
}

export async function statementPdf(st: Statement, orgName: string, options: StatementPdfOptions = {}): Promise<Uint8Array> {
  const columns = columnsFor(!st.client);
  const doc = createElement(StatementDoc, {
    meta: { title: 'Statement', client: st.client ?? orgName, period: { label: date(st.to), lines: [`Period: ${date(st.from)} to ${date(st.to)}`, 'Currency: INR (₹)'] } },
    party: { title: 'Party details', items: partyItems(st, orgName, options.address) },
    columns,
    rows: st.lines.map(rowOf),
    totals: { invoiceDate: 'Total', amount: st.opening.inr + st.invoiced.inr, received: st.received.inr, closing: st.closing.inr },
    balance: { label: `Closing balance on ${date(st.to)}`, value: money(st.closing.inr) },
    notes: ['Part payments are already netted off each balance. Received is the balance a receipt cleared.'],
  });
  return new Uint8Array(await renderDocPdf(doc));
}
