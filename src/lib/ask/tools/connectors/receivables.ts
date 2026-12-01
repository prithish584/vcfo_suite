import 'server-only';

import { getManagerSheet, listEmailLog, listMySheets } from '@/db/repositories/receivables';
import { AGEING_BUCKETS, ageingBucket, type AgeingBucket } from '@/lib/receivables/ageing';
import { addDaysIso, daysBetweenIso, todayIst } from '@/lib/receivables/dates';
import { round2 } from '@/lib/receivables/fx';
import { isReceivablesStaffRole } from '@/lib/receivables/roles';
import type { ManagerInvoiceDto } from '@/lib/receivables/wire';
import type { StaffAreaContext } from '../staff-areas';
import { numberArg, type AskTool } from '../types';

/**
 * RECEIVABLES READ TOOLS (Phase 3 of docs/specs/ask-vcfo/MEMORY-AND-AGENTS-PLAN.md).
 *
 * Every read goes through the receivables repositories with the caller's AuthContext, so the
 * access rule is the one in `src/db/repositories/receivables/shared.ts`: a firm-wide admin reads
 * every sheet, a manager the sheets they own, and any staff member the sheets they are named an
 * editor of. A client, a client partner or a developer is refused before the first query, here
 * and again in the repository. A refusal answers `not_available`, never an error the model retries.
 *
 * Results carry client names, invoice numbers, dates and rupee amounts. They never carry email
 * addresses, phone numbers or the HTML of a sent email. Amounts come formatted ("₹1,23,456") next
 * to the plain number, so the model quotes a figure and never adds one up.
 */

/** Rows the model is handed; the card reads the same result. */
const MODEL_ROWS = 8;
/** A firm admin may see many sheets; the chat reads no more than this many in one turn. */
const MAX_SHEETS = 20;

export interface SheetInvoices {
  sheetId: string;
  sheetName: string;
  invoices: ManagerInvoiceDto[];
}

type Refused = { error: 'not_available' };

const refused: Refused = { error: 'not_available' };

/** "₹1,23,456" in the Indian grouping. */
export function formatInr(n: number): string {
  const v = Math.round(Number.isFinite(n) ? n : 0);
  return `${v < 0 ? '−' : ''}₹${Math.abs(v).toLocaleString('en-IN')}`;
}

function textArg(input: Record<string, unknown>, key: string): string | null {
  const raw = input[key];
  return typeof raw === 'string' && raw.trim() ? raw.trim().toLowerCase() : null;
}

/**
 * The open sheets of the caller, each with its live invoices, narrowed to a sheet name when one
 * was asked for. `not_available` when the caller has no receivables access at all or the
 * repository refuses the read.
 */
export async function readSheets(ctx: StaffAreaContext['ctx'], input: Record<string, unknown>): Promise<SheetInvoices[] | Refused> {
  if (!isReceivablesStaffRole(ctx.role)) return refused;
  try {
    const wanted = textArg(input, 'sheet');
    const sheets = (await listMySheets(ctx))
      .filter((s) => !wanted || s.name.toLowerCase().includes(wanted) || s.clientOrgName.toLowerCase().includes(wanted))
      .slice(0, MAX_SHEETS);
    const full = await Promise.all(sheets.map((s) => getManagerSheet(ctx, s.id)));
    return full.map((m) => ({ sheetId: m.sheet.id, sheetName: m.sheet.name, invoices: m.invoices }));
  } catch (error) {
    console.warn('[ask-vcfo] receivables read refused', error);
    return refused;
  }
}

/** Keeps an invoice when no client was asked for, or when its client name holds the words asked. */
function clientFilter(input: Record<string, unknown>): (inv: Pick<ManagerInvoiceDto, 'clientName'>) => boolean {
  const wanted = textArg(input, 'client');
  return (inv) => !wanted || inv.clientName.toLowerCase().includes(wanted);
}

const SCOPE_PROPS = {
  client: { type: 'string', description: 'Optional: part of a client name to narrow to' },
  sheet: { type: 'string', description: 'Optional: part of a receivables sheet name to narrow to' },
};

type BucketTotals = Record<AgeingBucket, { count: number; inr: number }>;

function emptyBuckets(): BucketTotals {
  return { not_due: { count: 0, inr: 0 }, '0-30': { count: 0, inr: 0 }, '31-60': { count: 0, inr: 0 }, '61-90': { count: 0, inr: 0 }, '90+': { count: 0, inr: 0 } };
}

/** One client's open balance and its ageing, as the outstanding tool returns it. */
export interface OutstandingRow {
  client: string;
  sheet: string;
  openCount: number;
  openInr: number;
  open: string;
  /** Invoices past their due date (an invoice due today is not overdue yet). */
  overdueInr: number;
  overdue: string;
  /** Days past due of the oldest open invoice; 0 when nothing is overdue. */
  oldestDaysOverdue: number;
  buckets: Array<{ bucket: AgeingBucket; label: string; count: number; inr: number }>;
  /** Disputed invoices are left out of the ageing, as on the sheet. */
  disputedCount: number;
}

/** Open balance per client with the ageing buckets of `src/lib/receivables/ageing.ts`, largest first. */
export function outstandingByClient(sheets: readonly SheetInvoices[], today: string, keep: (inv: ManagerInvoiceDto) => boolean = () => true) {
  const byClient = new Map<string, { client: string; sheet: string; buckets: BucketTotals; disputed: number; oldest: number; overdue: number }>();
  const totals = emptyBuckets();
  let totalOverdue = 0;
  for (const sheet of sheets) {
    for (const inv of sheet.invoices) {
      if (inv.status !== 'open' || !keep(inv)) continue;
      const key = `${sheet.sheetId}\u0000${inv.clientName}`;
      const row = byClient.get(key) ?? { client: inv.clientName, sheet: sheet.sheetName, buckets: emptyBuckets(), disputed: 0, oldest: 0, overdue: 0 };
      byClient.set(key, row);
      if (inv.disputed) {
        row.disputed += 1;
        continue;
      }
      const amount = Number(inv.amountInr) || 0;
      const bucket = ageingBucket(inv.dueDate, today);
      row.buckets[bucket].count += 1;
      row.buckets[bucket].inr = round2(row.buckets[bucket].inr + amount);
      totals[bucket].count += 1;
      totals[bucket].inr = round2(totals[bucket].inr + amount);
      const past = daysBetweenIso(inv.dueDate, today);
      if (past > 0) {
        row.overdue = round2(row.overdue + amount);
        totalOverdue = round2(totalOverdue + amount);
        row.oldest = Math.max(row.oldest, past);
      }
    }
  }
  const sum = (b: BucketTotals) => round2(AGEING_BUCKETS.reduce((s, x) => s + b[x.bucket].inr, 0));
  const count = (b: BucketTotals) => AGEING_BUCKETS.reduce((s, x) => s + b[x.bucket].count, 0);
  const rows: OutstandingRow[] = [...byClient.values()]
    .map((r) => {
      const openInr = sum(r.buckets);
      const overdueInr = r.overdue;
      return {
        client: r.client,
        sheet: r.sheet,
        openCount: count(r.buckets),
        openInr,
        open: formatInr(openInr),
        overdueInr,
        overdue: formatInr(overdueInr),
        oldestDaysOverdue: r.oldest,
        buckets: AGEING_BUCKETS.map((x) => ({ ...x, ...r.buckets[x.bucket] })),
        disputedCount: r.disputed,
      };
    })
    .filter((r) => r.openCount > 0 || r.disputedCount > 0)
    .sort((a, b) => b.openInr - a.openInr || a.client.localeCompare(b.client));
  const totalInr = sum(totals);
  return {
    rows,
    totals: {
      openCount: count(totals),
      openInr: totalInr,
      open: formatInr(totalInr),
      overdueInr: totalOverdue,
      overdue: formatInr(totalOverdue),
      buckets: AGEING_BUCKETS.map((x) => ({ ...x, ...totals[x.bucket], amount: formatInr(totals[x.bucket].inr) })),
    },
  };
}

export const RECEIVABLES_TOOLS: Record<string, AskTool<StaffAreaContext>> = {
  listReceivablesOutstanding: {
    definition: {
      name: 'listReceivablesOutstanding',
      description:
        'Money clients still owe the firm, per client, on the receivables sheets the caller may open: the open balance, the overdue part and the ageing buckets (not yet due, 0–30, 31–60, 61–90, over 90 days), with firm totals. Use for "who owes us", "outstanding", "ageing", "receivables of X".',
      input_schema: { type: 'object', properties: SCOPE_PROPS, required: [], additionalProperties: false },
    },
    run: async ({ ctx, data }, input) => {
      const sheets = await readSheets(ctx, input);
      if ('error' in sheets) return sheets;
      const today = todayIst(data.now);
      const { rows, totals } = outstandingByClient(sheets, today, clientFilter(input));
      return { asOf: today, sheets: sheets.length, count: rows.length, top: rows.slice(0, MODEL_ROWS), totals };
    },
  },
  listOverdueInvoices: {
    definition: {
      name: 'listOverdueInvoices',
      description:
        'Open receivable invoices past their due date, the most overdue first, with the client, invoice number, due date, days overdue, amount and any promised payment date. Disputed invoices are left out.',
      input_schema: {
        type: 'object',
        properties: { ...SCOPE_PROPS, limit: { type: 'number', description: 'How many invoices, default 8, max 20' } },
        required: [],
        additionalProperties: false,
      },
    },
    run: async ({ ctx, data }, input) => {
      const sheets = await readSheets(ctx, input);
      if ('error' in sheets) return sheets;
      const today = todayIst(data.now);
      const keep = clientFilter(input);
      const rows = sheets
        .flatMap((s) =>
          s.invoices
            .filter((inv) => inv.status === 'open' && !inv.disputed && keep(inv) && daysBetweenIso(inv.dueDate, today) > 0)
            .map((inv) => ({
              id: inv.id,
              client: inv.clientName,
              sheet: s.sheetName,
              invoiceNo: inv.invoiceNo ?? null,
              dueDate: inv.dueDate,
              daysOverdue: daysBetweenIso(inv.dueDate, today),
              amountInr: Number(inv.amountInr) || 0,
              amount: formatInr(Number(inv.amountInr) || 0),
              promisedOn: inv.promisedOn ?? null,
              remindersPaused: Boolean(inv.remindersPausedUntil && inv.remindersPausedUntil >= today),
            })),
        )
        .sort((a, b) => b.daysOverdue - a.daysOverdue || b.amountInr - a.amountInr);
      const total = round2(rows.reduce((s, r) => s + r.amountInr, 0));
      return { asOf: today, count: rows.length, total: formatInr(total), top: rows.slice(0, numberArg(input, 'limit', MODEL_ROWS, 20)) };
    },
  },
  listRecentReceipts: {
    definition: {
      name: 'listRecentReceipts',
      description: 'Receivable invoices marked received in the last few days (default 30), newest first, with the client, invoice number, paid date, amount and how it was paid.',
      input_schema: {
        type: 'object',
        properties: { ...SCOPE_PROPS, days: { type: 'number', description: 'How many days back, default 30, max 180' } },
        required: [],
        additionalProperties: false,
      },
    },
    run: async ({ ctx, data }, input) => {
      const sheets = await readSheets(ctx, input);
      if ('error' in sheets) return sheets;
      const today = todayIst(data.now);
      const from = addDaysIso(today, -numberArg(input, 'days', 30, 180));
      const keep = clientFilter(input);
      const rows = sheets
        .flatMap((s) =>
          s.invoices
            .filter((inv) => inv.status === 'received' && inv.paidOn && inv.paidOn >= from && inv.paidOn <= today && keep(inv))
            .map((inv) => {
              const paid = inv.paidAmount ?? inv.amountInr;
              return {
                id: inv.id,
                client: inv.clientName,
                sheet: s.sheetName,
                invoiceNo: inv.invoiceNo ?? null,
                paidOn: inv.paidOn!,
                paidInr: Number(paid) || 0,
                paid: formatInr(Number(paid) || 0),
                paidVia: inv.paidVia ?? null,
              };
            }),
        )
        .sort((a, b) => b.paidOn.localeCompare(a.paidOn));
      const total = round2(rows.reduce((s, r) => s + r.paidInr, 0));
      return { from, to: today, count: rows.length, total: formatInr(total), top: rows.slice(0, MODEL_ROWS) };
    },
  },
  listReceivablesFollowUps: {
    definition: {
      name: 'listReceivablesFollowUps',
      description:
        'The latest follow-up emails on the receivables sheets (reminders, roll-ups, collections, statements, payment received), newest first: what kind, to whom by name, subject, status and when. Use for "did we chase X", "last reminder", "what went out".',
      input_schema: {
        type: 'object',
        properties: {
          sheet: SCOPE_PROPS.sheet,
          recipient: { type: 'string', description: 'Optional: part of the recipient name to narrow to' },
          limit: { type: 'number', description: 'How many emails, default 8, max 20' },
        },
        required: [],
        additionalProperties: false,
      },
    },
    run: async ({ ctx }, input) => {
      if (!isReceivablesStaffRole(ctx.role)) return refused;
      try {
        const wanted = textArg(input, 'sheet');
        const who = textArg(input, 'recipient');
        const sheets = (await listMySheets(ctx))
          .filter((s) => !wanted || s.name.toLowerCase().includes(wanted) || s.clientOrgName.toLowerCase().includes(wanted))
          .slice(0, MAX_SHEETS);
        const logs = await Promise.all(sheets.map(async (s) => ({ sheet: s.name, rows: await listEmailLog(ctx, s.id, 50) })));
        const rows = logs
          .flatMap(({ sheet, rows: list }) =>
            list
              .filter((r) => !who || r.recipientName.toLowerCase().includes(who))
              .map((r) => ({
                id: r.id,
                sheet,
                kind: r.kind,
                recipient: r.recipientName,
                subject: r.subject,
                status: r.status,
                at: r.sentAt ?? r.createdAt,
                invoiceCount: r.invoiceCount ?? 0,
                sender: r.senderName,
              })),
          )
          .sort((a, b) => b.at.localeCompare(a.at));
        return { count: rows.length, top: rows.slice(0, numberArg(input, 'limit', MODEL_ROWS, 20)) };
      } catch (error) {
        console.warn('[ask-vcfo] receivables read refused', error);
        return refused;
      }
    },
  },
};
