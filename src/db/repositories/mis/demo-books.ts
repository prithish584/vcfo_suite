import 'server-only';
import { eq } from 'drizzle-orm';
import { db } from '@/db/client';
import { misBooks } from '@/db/schema';
import type { AuthContext } from '@/auth/guards';
import { isFirmWideAdmin } from '@/lib/auth';
import { DEMO_BOOK_NAMES, DEMO_BOOKS, DEMO_MONTHS, DEMO_SETTINGS, demoBook } from '@/lib/mis/demo-books';
import { createBook, deleteBook, updateBookSettings } from './books';
import { getDraftMonth, updateMonthChecks } from './dashboard';
import { createEmployee, mapTimesheetColumn } from './employees';
import { createManualNote } from './notes';
import { saveLedgerMap, saveReportHeads, saveServiceLines } from './setup';
import { forbidden, invalid } from './shared';
import { applyUpload, stageSalesUpload, stageTbUpload, stageTimesheetUpload } from './uploads';
import { publishMonth } from './versions';

/**
 * MIS — loads and removes the three demo books (owner, 3 Dec 2026: "Load demo books" on the MIS page
 * for firm-wide admins, so the demo can be shown on the live site without database access). The
 * set-up and the files come from `src/lib/mis/demo-books.ts`; everything goes through the app's own
 * create, stage, apply and publish code, as a person uploading the files would. Only books with one of
 * the three demo names are ever created or removed.
 */

export type DemoBookResult = { orgName: string; status: 'created' | 'exists'; bookId: string };

async function bookByName(orgName: string): Promise<string | null> {
  const [row] = await db.select({ id: misBooks.id }).from(misBooks).where(eq(misBooks.orgName, orgName)).limit(1);
  return row?.id ?? null;
}

/** The demo books that exist now, by name. */
export async function demoBooksPresent(ctx: AuthContext): Promise<string[]> {
  if (!isFirmWideAdmin(ctx.role)) throw forbidden('admin_only');
  const found: string[] = [];
  for (const name of DEMO_BOOK_NAMES) if (await bookByName(name)) found.push(name);
  return found;
}

/**
 * Creates demo book `index` (0, 1 or 2) with April to November 2026: April to October published,
 * November a draft. A book that already exists is left as it is. `managerUserId` defaults to the caller.
 */
export async function loadDemoBook(ctx: AuthContext, index: number, opts: { managerUserId?: string } = {}): Promise<DemoBookResult> {
  if (!isFirmWideAdmin(ctx.role)) throw forbidden('admin_only');
  const cfg = DEMO_BOOKS[index];
  if (!cfg) throw invalid('demo_book_unknown');
  const existing = await bookByName(cfg.orgName);
  if (existing) return { orgName: cfg.orgName, status: 'exists', bookId: existing };

  const demo = demoBook(cfg);
  const book = await createBook(ctx, { orgName: cfg.orgName, managerUserId: opts.managerUserId ?? ctx.userId, firstMonth: DEMO_MONTHS[0], currency: 'INR' });
  try {
    const lines = await saveServiceLines(ctx, book.id, demo.lines.map((l, k) => ({ code: l.code, name: l.name, kind: l.kind, sort: k })));
    const lineId = new Map(lines.map((l) => [l.code, l.id]));
    await updateBookSettings(ctx, book.id, {
      settings: { ...DEMO_SETTINGS, defaultOhAllocation: Object.fromEntries(demo.lines.filter((l) => l.oh).map((l) => [l.code, l.oh])) },
    });
    const heads = await saveReportHeads(
      ctx,
      book.id,
      demo.heads.map((h, k) => ({ name: h.name, type: h.type as never, serviceLineId: h.line ? lineId.get(h.line)! : null, sort: k })),
    );
    const headId = new Map(heads.map((h) => [h.name, h.id]));
    await saveLedgerMap(ctx, book.id, demo.heads.flatMap((h) => h.ledgers.map((l) => ({ ledger: l.ledger, headId: headId.get(h.name)! }))));
    for (const e of demo.employees) {
      await createEmployee(ctx, book.id, { code: e.code, name: e.name, serviceLineId: lineId.get(e.line)!, subLine: e.sub, department: e.line, category: `${e.line} - ${e.sub}`, fromMonth: DEMO_MONTHS[0] });
    }
    for (const c of demo.columns) await mapTimesheetColumn(ctx, book.id, { name: c.name, kind: c.kind, customerName: c.kind === 'customer' ? c.name : null });

    const balances = new Map<string, number>();
    const short = cfg.orgName.replace(/^Demo /, '').replace(/\s+/g, '_');
    for (const [i, month] of DEMO_MONTHS.entries()) {
      const people = demo.monthPeople(i);
      const tb = await stageTbUpload(ctx, book.id, { fileName: `${short}_TB_${month}.xlsx`, bytes: await demo.tbWorkbook(month, i, people, balances), month });
      await applyUpload(ctx, tb.upload.id);
      const ts = await stageTimesheetUpload(ctx, book.id, { fileName: `Cost-Centre_TimeSheet_${month}.xlsx`, bytes: await demo.timesheetWorkbook(month, people), month });
      await applyUpload(ctx, ts.upload.id);
      const revenue = (await getDraftMonth(ctx, book.id, month)).snapshot.kpis.revenue;
      const sales = await stageSalesUpload(ctx, book.id, { fileName: `${short}_Sales_by_Customer_${month}.csv`, bytes: demo.salesCsv(month, revenue), month });
      await applyUpload(ctx, sales.upload.id);
      // Tally's net profit typed in, so the cross-check passes.
      const pat = (await getDraftMonth(ctx, book.id, month)).snapshot.statement?.pat;
      if (typeof pat === 'number') await updateMonthChecks(ctx, book.id, month, { tallyNetProfit: Math.round(pat * 100) / 100 });
      if (i >= DEMO_MONTHS.length - 2) for (const n of demo.notes) await createManualNote(ctx, book.id, month, n);
      // The latest month stays a draft, so publishing can be shown.
      if (i < DEMO_MONTHS.length - 1) await publishMonth(ctx, book.id, month, i === 0 ? 'First close on VCFO' : '');
    }
  } catch (e) {
    // A half-built demo book is removed, so pressing the button again starts clean.
    await deleteBook(ctx, book.id, cfg.orgName).catch(() => undefined);
    throw e;
  }
  return { orgName: cfg.orgName, status: 'created', bookId: book.id };
}

/** Deletes the three demo books (and their stored files), by name; every other book is untouched. */
export async function removeDemoBooks(ctx: AuthContext): Promise<{ removed: string[] }> {
  if (!isFirmWideAdmin(ctx.role)) throw forbidden('admin_only');
  const removed: string[] = [];
  for (const name of DEMO_BOOK_NAMES) {
    const id = await bookByName(name);
    if (!id) continue;
    await deleteBook(ctx, id, name);
    removed.push(name);
  }
  return { removed };
}
