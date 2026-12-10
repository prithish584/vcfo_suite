import type { KpiData } from '@/lib/doc-kit';
import { money } from '@/lib/doc-kit';
import { addDaysIso, daysLeft, monthBlockTitle, monthShort } from './dates';
import type { SnapshotRow } from './model';
import { isOpen, monthsOf, receivedThisWeek, sumInr } from './summary';

/**
 * RECEIVABLES DOCUMENT MODEL — what the Excel, the PDF and the CSV of a receivables sheet agree on:
 * the status of a row, the month blocks (open rows and this week's receipts, by due date) and the
 * four KPI tiles. Pure; no layout here.
 */

/** The words the kit's status map knows: overdue is red, due today amber, received green, due later muted. */
export type RowStatus = 'received' | 'overdue' | 'due-today' | 'due-later';

export const ROW_STATUS_LABEL: Record<RowStatus, string> = {
  received: 'Received',
  overdue: 'Overdue',
  'due-today': 'Due today',
  'due-later': 'Due later',
};

export function rowStatus(r: Pick<SnapshotRow, 'status' | 'dueDate'>, today: string): RowStatus {
  if (!isOpen(r)) return 'received';
  const left = daysLeft(r.dueDate, today);
  if (left < 0) return 'overdue';
  return left === 0 ? 'due-today' : 'due-later';
}

/** The amount a row shows: what is open, or what was received. */
export const shownAmount = (r: SnapshotRow): number => (isOpen(r) ? r.amountInr : (r.paidAmount ?? r.amountInr));

export type MonthBlock = {
  month: string;
  /** "September-26 Receivables" */
  title: string;
  /** "Sep'26" */
  short: string;
  rows: SnapshotRow[];
  /** What is still open in the month. */
  openInr: number;
};

/** One block per invoice month with something to show, oldest first; rows by due date. */
export function monthBlocks(rows: readonly SnapshotRow[], today: string): MonthBlock[] {
  const blocks: MonthBlock[] = [];
  for (const month of monthsOf([...rows])) {
    const list = rows.filter((r) => r.invoiceMonth === month && (isOpen(r) || receivedThisWeek(r, today))).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
    if (list.length) blocks.push({ month, title: monthBlockTitle(month), short: monthShort(month), rows: list, openInr: sumInr(list.filter(isOpen)) });
  }
  return blocks;
}

/** Days past due as a positive number, or null when not overdue. */
export function daysOverdue(r: Pick<SnapshotRow, 'status' | 'dueDate'>, today: string): number | null {
  return isOpen(r) && daysLeft(r.dueDate, today) < 0 ? -daysLeft(r.dueDate, today) : null;
}

/** Total open, overdue, due this week (today to 7 days ahead) and received this month, as KPI tiles. */
export function receivablesKpis(rows: readonly SnapshotRow[], today: string): KpiData[] {
  const open = rows.filter(isOpen);
  const overdue = open.filter((r) => daysLeft(r.dueDate, today) < 0);
  const weekEnd = addDaysIso(today, 7);
  const dueWeek = open.filter((r) => r.dueDate >= today && r.dueDate <= weekEnd);
  const month = today.slice(0, 7);
  const received = rows.filter((r) => !isOpen(r) && r.paidOn?.startsWith(month));
  const count = (n: number) => `${n} invoice${n === 1 ? '' : 's'}`;
  return [
    { label: 'Total open', value: money(sumInr(open)), change: count(open.length), icon: '₹' },
    { label: 'Overdue', value: money(sumInr(overdue)), change: count(overdue.length), tone: overdue.length ? 'danger' : 'muted', icon: '!' },
    { label: 'Due this week', value: money(sumInr(dueWeek)), change: count(dueWeek.length), tone: 'warning', icon: 'W' },
    { label: 'Received this month', value: money(received.reduce((a, r) => a + shownAmount(r), 0)), change: count(received.length), tone: 'positive', icon: 'R' },
  ];
}
