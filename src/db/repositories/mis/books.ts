import 'server-only';
import { and, asc, eq, inArray, or } from 'drizzle-orm';
import { db } from '@/db/client';
import { misBookEditors, misBooks, misServiceLines, misUploads } from '@/db/schema';
import { serviceNotOff } from '@/db/repositories/scope-services';
import { deleteObject } from '@/storage/s3';
import type { AuthContext } from '@/auth/guards';
import { isAdminOrManager, isFirmWideAdmin } from '@/lib/auth';
import type { MisSettings } from '@/lib/mis/model';
import { CORPORATE_POOL, STANDARD_SERVICE_LINES } from '@/lib/mis/service-lines';
import { assertMisRole, forbidden, invalid, managedBook, managesAll, MONTH, scopedBook, UUID, type BookRow } from './shared';

/** MIS — the books (one per client organisation) and who may edit them. */

export type BookSummary = Pick<BookRow, 'id' | 'orgName' | 'managerUserId' | 'engagementId' | 'currency' | 'firstMonth'>;

const SUMMARY = {
  id: misBooks.id,
  orgName: misBooks.orgName,
  managerUserId: misBooks.managerUserId,
  engagementId: misBooks.engagementId,
  currency: misBooks.currency,
  firstMonth: misBooks.firstMonth,
};

/** The books the caller may edit: all for firm-wide admins and the MIS team; otherwise the ones they manage or edit. */
export async function listMyBooks(ctx: AuthContext): Promise<BookSummary[]> {
  assertMisRole(ctx);
  // A client whose Scope tab turns MIS off leaves this list (a book with no client stays).
  const inScope = serviceNotOff(misBooks.engagementId, 'svc-mis');
  if (await managesAll(ctx)) return db.select(SUMMARY).from(misBooks).where(inScope).orderBy(asc(misBooks.orgName));
  const editorOf = db.select({ id: misBookEditors.bookId }).from(misBookEditors).where(eq(misBookEditors.userId, ctx.userId));
  return db
    .select(SUMMARY)
    .from(misBooks)
    .where(and(or(eq(misBooks.managerUserId, ctx.userId), inArray(misBooks.id, editorOf)), inScope))
    .orderBy(asc(misBooks.orgName));
}

export type NewBook = {
  orgName: string;
  /** Firm-wide admins may name any manager; a manager's new book is always their own. */
  managerUserId?: string | null;
  engagementId?: string | null;
  currency?: string;
  /** YYYY-MM, the first month of the reporting year. */
  firstMonth?: string | null;
};

/** Whether the caller may start a book: a firm-wide admin, a manager or an MIS team member. */
export async function canStartBook(ctx: AuthContext): Promise<boolean> {
  assertMisRole(ctx);
  return isAdminOrManager(ctx.role) || (await managesAll(ctx));
}

/**
 * A firm-wide admin, a manager or an MIS team member starts a book. Other project leads cannot.
 * The book starts with SBC's four service lines and the Corporate overhead pool
 * (src/lib/mis/service-lines.ts); a set-up import later adds any line the client's workbook has.
 */
export async function createBook(ctx: AuthContext, input: NewBook): Promise<BookRow> {
  if (!(await canStartBook(ctx))) throw forbidden('manager_only');
  const orgName = input.orgName?.trim();
  if (!orgName) throw invalid('org_name_required');
  if (input.firstMonth && !MONTH.test(input.firstMonth)) throw invalid('bad_month');
  for (const id of [input.managerUserId, input.engagementId]) if (id && !UUID.test(id)) throw invalid('bad_id');
  const managerUserId = isFirmWideAdmin(ctx.role) ? (input.managerUserId ?? ctx.userId) : ctx.userId;
  const [book] = await db
    .insert(misBooks)
    .values({
      orgName,
      managerUserId,
      engagementId: input.engagementId ?? null,
      currency: (input.currency ?? 'INR').toUpperCase().slice(0, 3),
      firstMonth: input.firstMonth ? `${input.firstMonth}-01` : null,
      createdBy: ctx.userId,
    })
    .returning();
  await db.insert(misServiceLines).values([...STANDARD_SERVICE_LINES, CORPORATE_POOL].map((l) => ({ bookId: book.id, code: l.code, name: l.name, kind: l.kind, sort: l.sort })));
  return book;
}

export type BookPatch = {
  orgName?: string;
  currency?: string;
  firstMonth?: string | null;
  /** Merged into the stored settings. */
  settings?: Partial<MisSettings>;
  /** Firm-wide admins only. */
  managerUserId?: string | null;
};

export async function updateBookSettings(ctx: AuthContext, bookId: string, patch: BookPatch): Promise<BookRow> {
  const book = await managedBook(ctx, bookId);
  const set: Partial<typeof misBooks.$inferInsert> = { updatedAt: new Date() };
  if (patch.orgName !== undefined) {
    const orgName = patch.orgName.trim();
    if (!orgName) throw invalid('org_name_required');
    set.orgName = orgName;
  }
  if (patch.currency !== undefined) set.currency = patch.currency.toUpperCase().slice(0, 3);
  if (patch.firstMonth !== undefined) {
    if (patch.firstMonth && !MONTH.test(patch.firstMonth)) throw invalid('bad_month');
    set.firstMonth = patch.firstMonth ? `${patch.firstMonth}-01` : null;
  }
  if (patch.settings) set.settings = { ...book.settings, ...patch.settings };
  if (patch.managerUserId !== undefined) {
    if (!isFirmWideAdmin(ctx.role)) throw forbidden('admin_only');
    if (patch.managerUserId && !UUID.test(patch.managerUserId)) throw invalid('bad_id');
    set.managerUserId = patch.managerUserId;
  }
  const [row] = await db.update(misBooks).set(set).where(eq(misBooks.id, book.id)).returning();
  return row;
}

/** The firm-wide admins and the book's manager name extra editors. */
export async function addEditor(ctx: AuthContext, bookId: string, userId: string): Promise<void> {
  const book = await managedBook(ctx, bookId);
  if (!UUID.test(userId ?? '')) throw invalid('bad_id');
  await db.insert(misBookEditors).values({ bookId: book.id, userId, addedBy: ctx.userId }).onConflictDoNothing();
}

export async function removeEditor(ctx: AuthContext, bookId: string, userId: string): Promise<void> {
  const book = await managedBook(ctx, bookId);
  if (!UUID.test(userId ?? '')) throw invalid('bad_id');
  await db.delete(misBookEditors).where(and(eq(misBookEditors.bookId, book.id), eq(misBookEditors.userId, userId)));
}

export async function getBook(ctx: AuthContext, bookId: string) {
  return scopedBook(ctx, bookId);
}

/**
 * Deletes a whole MIS book (owner, 1 Dec 2026: to clear test data). Firm-wide admins only, and the
 * caller must type the book's name to confirm. Every MIS table cascades from the book row, so its
 * months, uploads, employees, versions, notes and sends go with it; the uploaded files are then
 * removed from storage. A file that cannot be removed is logged and does not undo the delete.
 */
export async function deleteBook(ctx: AuthContext, bookId: string, confirmName: string): Promise<{ deleted: true; files: number }> {
  assertMisRole(ctx);
  if (!isFirmWideAdmin(ctx.role)) throw forbidden('admin_only');
  const { book } = await scopedBook(ctx, bookId);
  const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
  if (norm(confirmName ?? '') !== norm(book.orgName)) throw invalid('name_mismatch');
  const files = await db.select({ key: misUploads.storageKey }).from(misUploads).where(eq(misUploads.bookId, book.id));
  await db.delete(misBooks).where(eq(misBooks.id, book.id));
  let removed = 0;
  for (const f of files) {
    try {
      await deleteObject(f.key);
      removed++;
    } catch (error) {
      console.error('[mis] uploaded file not removed', f.key, error instanceof Error ? error.message : error);
    }
  }
  return { deleted: true, files: removed };
}
