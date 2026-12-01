import 'server-only';

import { listLastTallySyncs, type TallySyncKind, type TallySyncResult, type TallyVoucherRow } from '@/db/repositories/receivables/tally-ask';
import type { StaffAreaContext } from '../staff-areas';
import { numberArg, type AskTool } from '../types';
import { inr, maskId, maskText, round2, stringArg } from './finance-shared';

/**
 * TALLY TOOLS — Ask VCFO reads what the last Sync from Tally brought in (MEMORY-AND-AGENTS-PLAN
 * Phase 3). Tally is never called: the rows are the vouchers the last finished sync of each
 * receivable sheet staged (`listLastTallySyncs`), so every answer carries the sync date and the
 * period it covered. Scoped like receivables: firm-wide admins see every sheet, others only the
 * sheets they manage or edit. Amounts are added up here and arrive formatted; GSTINs are masked.
 * `getTallyOutstanding` (ask-general 4.8, DECISIONS #10) answers what is still owed from the same
 * synced vouchers; no new connector report is needed.
 */

const MODEL_ROWS = 10;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const NO_SYNC = {
  error: 'no_sync' as const,
  message: 'No Sync from Tally has finished for a receivable sheet you edit. Press Sync on the sheet’s Tally tab first.',
};

const kindArg = (input: Record<string, unknown>): TallySyncKind | null => (input.kind === 'sales' || input.kind === 'receipts' ? input.kind : null);

async function read(ctx: StaffAreaContext['ctx'], input: Record<string, unknown>, kind: TallySyncKind | null): Promise<TallySyncResult[] | { error: 'not_available' }> {
  try {
    return await listLastTallySyncs(ctx, { sheet: stringArg(input, 'sheet'), kind });
  } catch (error) {
    console.warn('[ask-vcfo] tally read refused', error instanceof Error ? error.message : error);
    return { error: 'not_available' };
  }
}

/** A receipt row counts as money in; a skipped or rejected row was not taken onto the sheet but is still in Tally. */
const isReceipt = (sync: TallySyncResult, row: TallyVoucherRow) => sync.kind === 'receipts' || row.kind === 'receipt';

function partyFilter(input: Record<string, unknown>) {
  const party = stringArg(input, 'party')?.toLowerCase() ?? null;
  return (row: TallyVoucherRow) => !party || row.party.toLowerCase().includes(party);
}

function syncsOf(syncs: TallySyncResult[]) {
  return syncs.map((s) => ({ sheet: s.sheetName, tallyCompany: maskText(s.tallyCompany), kind: s.kind, from: s.from, to: s.to, syncedAt: s.syncedAt, vouchers: s.vouchersRead, truncated: s.truncated }));
}

const monthKey = (day: string | null) => (day && /^\d{4}-\d{2}/.test(day) ? day.slice(0, 7) : null);
const monthLabel = (key: string) => `${MONTHS[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}`;

export const GET_TALLY_LEDGERS_TOOL: AskTool<StaffAreaContext> = {
  definition: {
    name: 'getTallyLedgers',
    description:
      'Party ledgers from the last Sync from Tally of each receivable sheet you edit (Tally is not called live): per party the sales and receipts in the synced period, the totals, and sales by month. Every result carries the sync date and period; say how old the data is. Filter by sheet (sheet or client organisation name) and party.',
    input_schema: {
      type: 'object',
      properties: {
        sheet: { type: 'string', description: 'Part of a receivable sheet name or its client organisation' },
        party: { type: 'string', description: 'Part of a party (ledger) name' },
        limit: { type: 'integer', description: 'How many parties to list, 1 to 20' },
      },
      required: [],
      additionalProperties: false,
    },
  },
  run: async ({ ctx }, input) => {
    const syncs = await read(ctx, input, null);
    if ('error' in syncs) return syncs;
    if (syncs.length === 0) return NO_SYNC;
    const keep = partyFilter(input);
    const parties = new Map<string, { party: string; gstin: string | null; sales: number; receipts: number; vouchers: number }>();
    const months = new Map<string, number>();
    let sales = 0;
    let receipts = 0;
    for (const sync of syncs) {
      for (const row of sync.rows) {
        if (!keep(row)) continue;
        const key = row.party.trim().toLowerCase();
        const p = parties.get(key) ?? { party: row.party.trim(), gstin: row.gstin, sales: 0, receipts: 0, vouchers: 0 };
        p.vouchers += 1;
        p.gstin = p.gstin ?? row.gstin;
        if (isReceipt(sync, row)) {
          p.receipts = round2(p.receipts + row.amountInr);
          receipts = round2(receipts + row.amountInr);
        } else {
          p.sales = round2(p.sales + row.amountInr);
          sales = round2(sales + row.amountInr);
          const m = monthKey(row.invoiceDate);
          if (m) months.set(m, round2((months.get(m) ?? 0) + row.amountInr));
        }
        parties.set(key, p);
      }
    }
    const limit = numberArg(input, 'limit', MODEL_ROWS, 20);
    const ranked = [...parties.values()].sort((a, b) => b.sales + b.receipts - (a.sales + a.receipts) || a.party.localeCompare(b.party));
    return {
      source: 'Tally (last sync)',
      syncedAt: syncs[0]!.syncedAt,
      syncs: syncsOf(syncs),
      count: ranked.length,
      totals: { sales: inr(sales), receipts: inr(receipts), salesValue: sales, receiptsValue: receipts },
      /** Sales by voucher month, oldest first: what was billed when, not what is still owed. */
      salesByMonth: [...months.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .slice(-8)
        .map(([key, value]) => ({ label: monthLabel(key), amount: inr(value), value })),
      top: ranked.slice(0, limit).map((p) => ({
        party: maskText(p.party),
        sales: inr(p.sales),
        receipts: inr(p.receipts),
        salesValue: p.sales,
        receiptsValue: p.receipts,
        vouchers: p.vouchers,
        gstin: maskId(p.gstin),
      })),
    };
  },
};

export const LIST_TALLY_VOUCHERS_TOOL: AskTool<StaffAreaContext> = {
  definition: {
    name: 'listTallyVouchers',
    description:
      'Vouchers from the last Sync from Tally of each receivable sheet you edit (Tally is not called live): sales invoices or receipts with date, voucher number, party, amount and where the row stands in the approval panel. Every result carries the sync date and period. Filter by sheet, party and kind (sales or receipts).',
    input_schema: {
      type: 'object',
      properties: {
        sheet: { type: 'string', description: 'Part of a receivable sheet name or its client organisation' },
        party: { type: 'string', description: 'Part of a party (ledger) name' },
        kind: { type: 'string', enum: ['sales', 'receipts'], description: 'sales or receipts; both when left out' },
        limit: { type: 'integer', description: 'How many vouchers to list, 1 to 20' },
      },
      required: [],
      additionalProperties: false,
    },
  },
  run: async ({ ctx }, input) => {
    const syncs = await read(ctx, input, kindArg(input));
    if ('error' in syncs) return syncs;
    if (syncs.length === 0) return NO_SYNC;
    const keep = partyFilter(input);
    const rows = syncs
      .flatMap((sync) =>
        sync.rows.filter(keep).map((row) => ({
          sheet: sync.sheetName,
          kind: isReceipt(sync, row) ? ('receipt' as const) : ('sales' as const),
          date: (isReceipt(sync, row) ? row.receivedOn : row.invoiceDate) ?? row.invoiceDate,
          voucherNo: maskText(isReceipt(sync, row) ? (row.receiptNo ?? row.invoiceNo) : row.invoiceNo),
          against: isReceipt(sync, row) ? maskText(row.invoiceNo) : null,
          party: maskText(row.party) ?? '',
          amountValue: row.amountInr,
          amount: inr(row.amountInr),
          dueDate: isReceipt(sync, row) ? null : row.dueDate,
          approval: row.status,
          gstin: maskId(row.gstin),
        })),
      )
      .sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
    const sum = (kind: 'sales' | 'receipt') => round2(rows.filter((r) => r.kind === kind).reduce((s, r) => s + r.amountValue, 0));
    const limit = numberArg(input, 'limit', MODEL_ROWS, 20);
    return {
      source: 'Tally (last sync)',
      syncedAt: syncs[0]!.syncedAt,
      syncs: syncsOf(syncs),
      count: rows.length,
      totals: { sales: inr(sum('sales')), receipts: inr(sum('receipt')) },
      top: rows.slice(0, limit),
    };
  },
};

const DAY_MS = 86_400_000;
const AGE_BUCKETS = [
  { label: 'Not yet due', max: 0 },
  { label: '1 to 30 days overdue', max: 30 },
  { label: '31 to 60 days overdue', max: 60 },
  { label: '61 to 90 days overdue', max: 90 },
  { label: 'Over 90 days overdue', max: Infinity },
] as const;

const daysPastDue = (dueDate: string | null, today: string) =>
  dueDate && /^\d{4}-\d{2}-\d{2}$/.test(dueDate) && dueDate < today ? Math.round((Date.parse(today) - Date.parse(dueDate)) / DAY_MS) : 0;

/**
 * DECISIONS #10 (C4 c): what parties still owe, from the vouchers the last syncs already hold.
 * Each synced sales invoice, less the synced receipts made against its number on the same sheet,
 * is the open balance; a receipt that names no synced invoice is listed apart as unmatched. It
 * cannot see opening balances or invoices outside the synced period, and says so in `basis`.
 */
export const GET_TALLY_OUTSTANDING_TOOL: AskTool<StaffAreaContext> = {
  definition: {
    name: 'getTallyOutstanding',
    description:
      'What parties still owe, from the last Sync from Tally of each receivable sheet you edit (Tally is not called live): each synced sales invoice less the receipts made against it, the overdue amount by age, the overdue invoices, and receipts that match no synced invoice. It covers only invoices in the synced period, not opening balances: say so, and say the sync date. Filter by sheet and party.',
    input_schema: {
      type: 'object',
      properties: {
        sheet: { type: 'string', description: 'Part of a receivable sheet name or its client organisation' },
        party: { type: 'string', description: 'Part of a party (ledger) name' },
        limit: { type: 'integer', description: 'How many parties and overdue invoices to list, 1 to 20' },
      },
      required: [],
      additionalProperties: false,
    },
  },
  run: async ({ ctx, data }, input) => {
    const syncs = await read(ctx, input, null);
    if ('error' in syncs) return syncs;
    if (syncs.length === 0) return NO_SYNC;
    const keep = partyFilter(input);
    const today = data.now.toISOString().slice(0, 10);
    type Open = { sheet: string; party: string; invoiceNo: string | null; invoiceDate: string | null; dueDate: string | null; amount: number; received: number };
    const invoices = new Map<string, Open>();
    const keyOf = (sheetId: string, invoiceNo: string | null) => (invoiceNo ? `${sheetId}|${invoiceNo.trim().toLowerCase()}` : null);
    // Sales first, so a receipt in another sync of the same sheet finds its invoice.
    for (const sync of syncs) {
      sync.rows.forEach((row, i) => {
        if (isReceipt(sync, row) || !keep(row)) return;
        const key = keyOf(sync.sheetId, row.invoiceNo) ?? `${sync.sheetId}|#${sync.kind}-${i}`;
        const prior = invoices.get(key);
        // The same invoice staged twice (sales and a re-sync) counts once.
        if (prior) return;
        invoices.set(key, { sheet: sync.sheetName, party: row.party.trim(), invoiceNo: row.invoiceNo, invoiceDate: row.invoiceDate, dueDate: row.dueDate, amount: row.amountInr, received: 0 });
      });
    }
    const unmatched = new Map<string, number>();
    for (const sync of syncs) {
      for (const row of sync.rows) {
        if (!isReceipt(sync, row) || !keep(row)) continue;
        const key = keyOf(sync.sheetId, row.invoiceNo);
        const invoice = key ? invoices.get(key) : undefined;
        if (invoice) invoice.received = round2(invoice.received + row.amountInr);
        else unmatched.set(row.party.trim(), round2((unmatched.get(row.party.trim()) ?? 0) + row.amountInr));
      }
    }

    const ages = AGE_BUCKETS.map((b) => ({ label: b.label, value: 0, invoices: 0 }));
    const parties = new Map<string, { party: string; outstanding: number; overdue: number; oldestDays: number; invoices: number }>();
    const overdue: Array<Open & { balance: number; days: number }> = [];
    let outstanding = 0;
    let overdueTotal = 0;
    for (const inv of invoices.values()) {
      const balance = round2(inv.amount - inv.received);
      if (balance <= 0.005) continue;
      const days = daysPastDue(inv.dueDate, today);
      const bucket = AGE_BUCKETS.findIndex((b) => days <= b.max);
      ages[bucket]!.value = round2(ages[bucket]!.value + balance);
      ages[bucket]!.invoices += 1;
      outstanding = round2(outstanding + balance);
      const p = parties.get(inv.party.toLowerCase()) ?? { party: inv.party, outstanding: 0, overdue: 0, oldestDays: 0, invoices: 0 };
      p.outstanding = round2(p.outstanding + balance);
      p.invoices += 1;
      if (days > 0) {
        overdueTotal = round2(overdueTotal + balance);
        p.overdue = round2(p.overdue + balance);
        p.oldestDays = Math.max(p.oldestDays, days);
        overdue.push({ ...inv, balance, days });
      }
      parties.set(inv.party.toLowerCase(), p);
    }
    const limit = numberArg(input, 'limit', MODEL_ROWS, 20);
    const unmatchedTotal = round2([...unmatched.values()].reduce((s, v) => s + v, 0));
    return {
      source: 'Tally (last sync)',
      syncedAt: syncs[0]!.syncedAt,
      syncs: syncsOf(syncs),
      basis: 'Synced sales invoices less the synced receipts against them, as of today. Opening balances and invoices outside the synced period are not included, so this is not the Tally closing balance.',
      asOf: today,
      totals: { outstanding: inr(outstanding), overdue: inr(overdueTotal), unmatchedReceipts: inr(unmatchedTotal), outstandingValue: outstanding, overdueValue: overdueTotal, unmatchedReceiptsValue: unmatchedTotal },
      ageing: ages.map((a) => ({ label: a.label, amount: inr(a.value), value: a.value, invoices: a.invoices })),
      count: parties.size,
      parties: [...parties.values()]
        .sort((a, b) => b.outstanding - a.outstanding || a.party.localeCompare(b.party))
        .slice(0, limit)
        .map((p) => ({ party: maskText(p.party), outstanding: inr(p.outstanding), overdue: inr(p.overdue), outstandingValue: p.outstanding, overdueValue: p.overdue, oldestDaysOverdue: p.oldestDays, invoices: p.invoices })),
      overdueInvoices: overdue
        .sort((a, b) => b.days - a.days || b.balance - a.balance)
        .slice(0, limit)
        .map((o) => ({ sheet: o.sheet, party: maskText(o.party), invoiceNo: maskText(o.invoiceNo), invoiceDate: o.invoiceDate, dueDate: o.dueDate, daysOverdue: o.days, balance: inr(o.balance), balanceValue: o.balance })),
      ...(unmatched.size > 0
        ? { unmatchedReceipts: [...unmatched.entries()].slice(0, limit).map(([party, value]) => ({ party: maskText(party), amount: inr(value), value })) }
        : {}),
    };
  },
};

/** Keyed like `STAFF_AREA_TOOLS`, so the pipeline and the agent can spread it into that map. */
export const TALLY_TOOLS: Record<string, AskTool<StaffAreaContext>> = {
  getTallyLedgers: GET_TALLY_LEDGERS_TOOL,
  listTallyVouchers: LIST_TALLY_VOUCHERS_TOOL,
  getTallyOutstanding: GET_TALLY_OUTSTANDING_TOOL,
};
