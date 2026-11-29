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

/** Keyed like `STAFF_AREA_TOOLS`, so the pipeline and the agent can spread it into that map. */
export const TALLY_TOOLS: Record<string, AskTool<StaffAreaContext>> = {
  getTallyLedgers: GET_TALLY_LEDGERS_TOOL,
  listTallyVouchers: LIST_TALLY_VOUCHERS_TOOL,
};
