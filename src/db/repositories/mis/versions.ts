import 'server-only';
import { and, desc, eq, max } from 'drizzle-orm';
import { db } from '@/db/client';
import { misMonths, misVersions } from '@/db/schema';
import type { AuthContext } from '@/auth/guards';
import type { MisSnapshot } from '@/lib/mis/model';
import { assembleDraft } from '@/lib/mis/snapshot';
import { loadDraftInput } from './dashboard';
import { conflict, ensureMonth, managedBook, MONTH, notFound, scopedBook, UUID } from './shared';

/**
 * MIS — published versions (docs/specs/mis/PLAN.md, section 3). "Update" freezes the month as it
 * stands into the next version; the email and the Excel pack read only versions, so what was sent
 * is always what was published. Only the firm-wide admins and the book's manager publish, and only
 * when no check fails (a note can explain the explainable ones).
 */

export type VersionSummary = { id: string; monthId: string; seq: number; note: string; publishedAt: Date; publishedByName: string };
export type VersionDto = VersionSummary & { bookId: string; snapshot: MisSnapshot };

export async function publishMonth(ctx: AuthContext, bookId: string, month: string, note = ''): Promise<VersionSummary> {
  const book = await managedBook(ctx, bookId);
  const m = await ensureMonth(book.id, month);
  const draft = assembleDraft(await loadDraftInput(book, m));
  if (!draft.publishable) throw conflict('checks_failing');
  return db.transaction(async (tx) => {
    const [{ top }] = await tx.select({ top: max(misVersions.seq) }).from(misVersions).where(eq(misVersions.monthId, m.id));
    const [v] = await tx
      .insert(misVersions)
      .values({
        bookId: book.id,
        monthId: m.id,
        seq: (top ?? 0) + 1,
        snapshot: draft.snapshot,
        note: note.trim().slice(0, 500),
        publishedBy: ctx.userId,
        publishedByName: ctx.name ?? '',
      })
      .returning();
    await tx.update(misMonths).set({ publishedVersionId: v.id, updatedAt: new Date() }).where(eq(misMonths.id, m.id));
    return { id: v.id, monthId: v.monthId, seq: v.seq, note: v.note, publishedAt: v.publishedAt, publishedByName: v.publishedByName };
  });
}

/** A book's versions, newest first; one month's when `month` is given. */
export async function listVersions(ctx: AuthContext, bookId: string, month?: string): Promise<VersionSummary[]> {
  const { book } = await scopedBook(ctx, bookId);
  const cols = { id: misVersions.id, monthId: misVersions.monthId, seq: misVersions.seq, note: misVersions.note, publishedAt: misVersions.publishedAt, publishedByName: misVersions.publishedByName };
  if (month && MONTH.test(month)) {
    const m = await ensureMonth(book.id, month);
    return db.select(cols).from(misVersions).where(and(eq(misVersions.bookId, book.id), eq(misVersions.monthId, m.id))).orderBy(desc(misVersions.publishedAt));
  }
  return db.select(cols).from(misVersions).where(eq(misVersions.bookId, book.id)).orderBy(desc(misVersions.publishedAt));
}

export async function getVersion(ctx: AuthContext, versionId: string): Promise<VersionDto> {
  if (!UUID.test(versionId ?? '')) throw notFound();
  const [v] = await db.select().from(misVersions).where(eq(misVersions.id, versionId)).limit(1);
  if (!v) throw notFound();
  await scopedBook(ctx, v.bookId);
  return { id: v.id, bookId: v.bookId, monthId: v.monthId, seq: v.seq, note: v.note, publishedAt: v.publishedAt, publishedByName: v.publishedByName, snapshot: v.snapshot };
}
