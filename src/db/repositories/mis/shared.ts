import 'server-only';
import { and, eq } from 'drizzle-orm';
import { db } from '@/db/client';
import { misBookEditors, misBooks, misMonths, misTeamMembers } from '@/db/schema';
import type { AuthContext } from '@/auth/guards';
import { isAdminOrManager, isFirmWideAdmin } from '@/lib/auth';
import { isMisStaffRole } from '@/lib/mis/roles';

/**
 * MIS — shared parts of the repositories: who may act, errors and the month row.
 *
 * >>> ACCESS CONTROL (docs/specs/mis/PLAN.md, section 3) <<<
 *   A book belongs to one manager (`mis_books.manager_user_id`). That manager, the firm-wide admins
 *   (super admin, admin) and the staff named in `mis_book_editors` read and write it; any other
 *   manager or project lead reads it as not found. Clients, partners and developers are refused
 *   before the first query. Per-employee salaries are for the firm-wide admins and the book's
 *   manager only; editors see salary totals by customer and service line.
 *
 *   The MIS team (`mis_team_members`, owner 30 Nov 2026) manages every book as a firm-wide admin
 *   does, whatever the member's app role, inside MIS only. A member must still hold a staff role.
 */

export type BookRow = typeof misBooks.$inferSelect;
export type MonthRow = typeof misMonths.$inferSelect;

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

export class MisError extends Error {
  constructor(
    /** 502 is only for a read from another system (Zoho) that failed. */
    readonly status: 400 | 403 | 404 | 409 | 502,
    readonly code: string,
  ) {
    super(code);
  }
}

export const notFound = () => new MisError(404, 'not_found');
export const invalid = (code: string) => new MisError(400, code);
export const conflict = (code: string) => new MisError(409, code);
export const forbidden = (code = 'forbidden') => new MisError(403, code);

/** Throws before any query for a role that can never see MIS. */
export function assertMisRole(ctx: AuthContext): void {
  if (!isMisStaffRole(ctx.role)) throw notFound();
}

/** The part of the rule that needs no query: a firm-wide admin or the book's own manager. */
export function mayManageBook(ctx: AuthContext, book: Pick<BookRow, 'managerUserId'>): boolean {
  return isFirmWideAdmin(ctx.role) || (book.managerUserId !== null && book.managerUserId === ctx.userId && isAdminOrManager(ctx.role));
}

/** True when the person is on the MIS team (manages every book). */
export async function isMisTeam(userId: string): Promise<boolean> {
  const [row] = await db.select({ userId: misTeamMembers.userId }).from(misTeamMembers).where(eq(misTeamMembers.userId, userId)).limit(1);
  return Boolean(row);
}

/** A firm-wide admin or an MIS team member: sees, starts and manages every book. */
export async function managesAll(ctx: AuthContext): Promise<boolean> {
  return isFirmWideAdmin(ctx.role) || (await isMisTeam(ctx.userId));
}

/** True when the person is named as an extra editor of the book. */
export async function isBookEditor(userId: string, bookId: string): Promise<boolean> {
  const [row] = await db
    .select({ userId: misBookEditors.userId })
    .from(misBookEditors)
    .where(and(eq(misBookEditors.bookId, bookId), eq(misBookEditors.userId, userId)))
    .limit(1);
  return Boolean(row);
}

export type BookAccess = { book: BookRow; manages: boolean };

/**
 * The book, if and only if the caller may edit it; anything else reads as not found.
 * `manages` is true for the firm-wide admins and the book's manager: they also see per-employee
 * salaries and manage the editors.
 */
export async function scopedBook(ctx: AuthContext, bookId: string): Promise<BookAccess> {
  assertMisRole(ctx);
  if (!UUID.test(bookId ?? '')) throw notFound();
  const [book] = await db.select().from(misBooks).where(eq(misBooks.id, bookId)).limit(1);
  if (!book) throw notFound();
  if (mayManageBook(ctx, book)) return { book, manages: true };
  if (await isMisTeam(ctx.userId)) return { book, manages: true };
  if (await isBookEditor(ctx.userId, book.id)) return { book, manages: false };
  throw notFound();
}

/** Like `scopedBook`, but only the firm-wide admins and the book's manager pass. */
export async function managedBook(ctx: AuthContext, bookId: string): Promise<BookRow> {
  const access = await scopedBook(ctx, bookId);
  if (!access.manages) throw forbidden('manager_only');
  return access.book;
}

/** "2026-04" → "2026-04-01". */
export function monthDate(month: string): string {
  if (!MONTH.test(month ?? '')) throw invalid('bad_month');
  return `${month}-01`;
}

/** The book's row for a month, created on first use. */
export async function ensureMonth(bookId: string, month: string): Promise<MonthRow> {
  const day = monthDate(month);
  const [found] = await db
    .select()
    .from(misMonths)
    .where(and(eq(misMonths.bookId, bookId), eq(misMonths.month, day)))
    .limit(1);
  if (found) return found;
  const [created] = await db
    .insert(misMonths)
    .values({ bookId, month: day })
    .onConflictDoNothing()
    .returning();
  if (created) return created;
  const [again] = await db
    .select()
    .from(misMonths)
    .where(and(eq(misMonths.bookId, bookId), eq(misMonths.month, day)))
    .limit(1);
  return again;
}

/** Numeric columns arrive as strings; null stays null. */
export function num(v: string | number | null | undefined): number | null {
  if (v === null || v === undefined) return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}
