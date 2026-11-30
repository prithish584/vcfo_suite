import 'server-only';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '@/db/client';
import { misBooks, misLedgerMap, misOhAlloc, misReportHeads, misServiceLines } from '@/db/schema';
import type { AuthContext } from '@/auth/guards';
import { HEAD_TYPES, ledgerKey, type HeadType, type LedgerMap, type OhAllocation, type ReportHead, type ServiceLine, type ServiceLineKind } from '@/lib/mis/model';
import type { LegacySetup } from '@/lib/mis/setup/import-legacy';
import { ensureMonth, invalid, managedBook, num, scopedBook, UUID } from './shared';

/**
 * MIS — a book's set-up: service lines, report heads, the ledger map and the corporate OH %.
 *
 * Who may change what: the service lines and report heads shape every number, so only the firm-wide
 * admins and the book's manager change them (and import them from a legacy workbook). Anyone who
 * may edit the book maps a new ledger or sets a month's OH %, because both are part of closing a
 * month.
 */

const KINDS = new Set<ServiceLineKind>(['line', 'overhead_pool']);
const TYPES = new Set<string>(HEAD_TYPES);

export async function listServiceLines(ctx: AuthContext, bookId: string): Promise<ServiceLine[]> {
  const { book } = await scopedBook(ctx, bookId);
  return serviceLinesOf(book.id);
}

export async function serviceLinesOf(bookId: string): Promise<ServiceLine[]> {
  const rows = await db.select().from(misServiceLines).where(eq(misServiceLines.bookId, bookId)).orderBy(asc(misServiceLines.sort));
  return rows.filter((r) => r.active).map((r) => ({ id: r.id, code: r.code, name: r.name, kind: r.kind as ServiceLineKind, sort: r.sort }));
}

export type ServiceLineInput = { code: string; name?: string; kind: ServiceLineKind; sort: number; active?: boolean };

/** Adds or updates service lines by code. Lines left out are kept (a line is retired with `active: false`). */
export async function saveServiceLines(ctx: AuthContext, bookId: string, lines: ServiceLineInput[]): Promise<ServiceLine[]> {
  const book = await managedBook(ctx, bookId);
  const seen = new Set<string>();
  for (const l of lines) {
    const code = l.code?.trim();
    if (!code || !KINDS.has(l.kind)) throw invalid('bad_service_line');
    if (seen.has(code.toLowerCase())) throw invalid('duplicate_service_line');
    seen.add(code.toLowerCase());
  }
  for (const l of lines) {
    const code = l.code.trim();
    await db
      .insert(misServiceLines)
      .values({ bookId: book.id, code, name: l.name?.trim() || code, kind: l.kind, sort: l.sort, active: l.active ?? true })
      .onConflictDoUpdate({
        target: [misServiceLines.bookId, misServiceLines.code],
        set: { name: l.name?.trim() || code, kind: l.kind, sort: l.sort, active: l.active ?? true },
      });
  }
  return serviceLinesOf(book.id);
}

export async function listReportHeads(ctx: AuthContext, bookId: string): Promise<ReportHead[]> {
  const { book } = await scopedBook(ctx, bookId);
  return reportHeadsOf(book.id);
}

export async function reportHeadsOf(bookId: string): Promise<ReportHead[]> {
  const rows = await db.select().from(misReportHeads).where(eq(misReportHeads.bookId, bookId)).orderBy(asc(misReportHeads.sort));
  return rows.map((r) => ({ id: r.id, name: r.name, type: r.type as HeadType, serviceLineId: r.serviceLineId, sort: r.sort }));
}

export type ReportHeadInput = { name: string; type: HeadType; serviceLineId: string | null; sort: number };

/** Adds or updates report heads by name. A head's line must be one of the book's lines. */
export async function saveReportHeads(ctx: AuthContext, bookId: string, heads: ReportHeadInput[]): Promise<ReportHead[]> {
  const book = await managedBook(ctx, bookId);
  const lineIds = new Set((await serviceLinesOf(book.id)).map((l) => l.id));
  for (const h of heads) {
    if (!h.name?.trim() || !TYPES.has(h.type)) throw invalid('bad_report_head');
    if (h.serviceLineId && !lineIds.has(h.serviceLineId)) throw invalid('unknown_service_line');
  }
  for (const h of heads) {
    const name = h.name.trim();
    const serviceLineId = h.type === 'cash' || h.type === 'not_in_mis' ? null : h.serviceLineId;
    await db
      .insert(misReportHeads)
      .values({ bookId: book.id, name, type: h.type, serviceLineId, sort: h.sort })
      .onConflictDoUpdate({ target: [misReportHeads.bookId, misReportHeads.name], set: { type: h.type, serviceLineId, sort: h.sort } });
  }
  return reportHeadsOf(book.id);
}

export async function ledgerMapOf(bookId: string): Promise<LedgerMap> {
  const rows = await db.select({ key: misLedgerMap.ledgerKey, headId: misLedgerMap.reportHeadId }).from(misLedgerMap).where(eq(misLedgerMap.bookId, bookId));
  return Object.fromEntries(rows.map((r) => [r.key, r.headId]));
}

export async function getLedgerMap(ctx: AuthContext, bookId: string): Promise<LedgerMap> {
  const { book } = await scopedBook(ctx, bookId);
  return ledgerMapOf(book.id);
}

/** Maps ledgers to heads. Merges into the saved map: ledgers not named here keep their head. */
export async function saveLedgerMap(ctx: AuthContext, bookId: string, entries: Array<{ ledger: string; headId: string }>): Promise<number> {
  const { book } = await scopedBook(ctx, bookId);
  if (entries.length === 0) return 0;
  const headIds = [...new Set(entries.map((e) => e.headId))];
  if (headIds.some((id) => !UUID.test(id ?? ''))) throw invalid('unknown_report_head');
  const known = await db
    .select({ id: misReportHeads.id })
    .from(misReportHeads)
    .where(and(eq(misReportHeads.bookId, book.id), inArray(misReportHeads.id, headIds)));
  if (known.length !== headIds.length) throw invalid('unknown_report_head');
  const values = entries
    .filter((e) => e.ledger?.trim())
    .map((e) => ({ bookId: book.id, ledgerKey: ledgerKey(e.ledger), ledgerName: e.ledger.trim().replace(/\s+/g, ' '), reportHeadId: e.headId, updatedBy: ctx.userId }));
  await db
    .insert(misLedgerMap)
    .values(values)
    .onConflictDoUpdate({
      target: [misLedgerMap.bookId, misLedgerMap.ledgerKey],
      set: { reportHeadId: sql`excluded.report_head_id`, ledgerName: sql`excluded.ledger_name`, updatedBy: ctx.userId, updatedAt: new Date() },
    });
  return values.length;
}

/** The month's OH %, or the book's default when the month has none. */
export async function ohAllocationOf(bookId: string, monthId: string, defaults: Record<string, number> | undefined): Promise<OhAllocation> {
  const rows = await db.select().from(misOhAlloc).where(eq(misOhAlloc.monthId, monthId));
  if (rows.length) return Object.fromEntries(rows.map((r) => [r.serviceLineId, num(r.pct) ?? 0]));
  if (!defaults || Object.keys(defaults).length === 0) return {};
  const lines = await serviceLinesOf(bookId);
  return Object.fromEntries(lines.filter((l) => defaults[l.code] != null).map((l) => [l.id, defaults[l.code]]));
}

/**
 * Sets a month's corporate OH % (line id → 0..1). An empty object means "Not allocated". The total
 * is checked by the month's checks, not here, so a half-typed allocation can be saved.
 */
export async function setOhAlloc(ctx: AuthContext, bookId: string, month: string, alloc: OhAllocation): Promise<OhAllocation> {
  const { book } = await scopedBook(ctx, bookId);
  const lines = await serviceLinesOf(book.id);
  const revenueLines = new Set(lines.filter((l) => l.kind === 'line').map((l) => l.id));
  for (const [id, pct] of Object.entries(alloc)) {
    if (!revenueLines.has(id)) throw invalid('unknown_service_line');
    if (!(typeof pct === 'number' && pct >= 0 && pct <= 1)) throw invalid('bad_pct');
  }
  const m = await ensureMonth(book.id, month);
  await db.transaction(async (tx) => {
    await tx.delete(misOhAlloc).where(eq(misOhAlloc.monthId, m.id));
    const values = Object.entries(alloc)
      .filter(([, pct]) => pct > 0)
      .map(([serviceLineId, pct]) => ({ monthId: m.id, serviceLineId, pct: pct.toFixed(6) }));
    if (values.length) await tx.insert(misOhAlloc).values(values);
  });
  return Object.fromEntries(Object.entries(alloc).filter(([, p]) => p > 0));
}

export type LegacyImportResult = { serviceLines: number; heads: number; ledgers: number; warnings: string[] };

/** Stores the set-up read from a client's existing MIS workbook (`parseLegacyMisWorkbook`). */
export async function importLegacyMapping(ctx: AuthContext, bookId: string, setup: LegacySetup): Promise<LegacyImportResult> {
  const book = await managedBook(ctx, bookId);
  const lines = await saveServiceLines(
    ctx,
    book.id,
    setup.serviceLines.map((l) => ({ code: l.name, name: l.name, kind: l.kind, sort: l.sort })),
  );
  const lineByName = new Map(lines.map((l) => [l.code.toLowerCase(), l.id]));
  const heads = await saveReportHeads(
    ctx,
    book.id,
    setup.heads.map((h) => ({ name: h.name, type: h.type, serviceLineId: h.serviceLine ? (lineByName.get(h.serviceLine.toLowerCase()) ?? null) : null, sort: h.sort })),
  );
  const headByName = new Map(heads.map((h) => [h.name.toLowerCase(), h.id]));
  const entries = setup.ledgerMap
    .map((m) => ({ ledger: m.ledger, headId: headByName.get(m.head.toLowerCase()) ?? '' }))
    .filter((e) => e.headId);
  const ledgers = await saveLedgerMap(ctx, book.id, entries);

  const defaultOhAllocation = Object.fromEntries(setup.serviceLines.filter((l) => l.allocationPct).map((l) => [l.name, l.allocationPct as number]));
  await db
    .update(misBooks)
    .set({ settings: { ...book.settings, amountsIn: setup.amountsIn, defaultOhAllocation }, updatedAt: new Date() })
    .where(eq(misBooks.id, book.id));
  return { serviceLines: lines.length, heads: heads.length, ledgers, warnings: setup.warnings };
}
