import 'server-only';
import { randomBytes } from 'node:crypto';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { db } from '@/db/client';
import { misBooks, misMonths, misShareLinks, misShareViews, misVersions } from '@/db/schema';
import type { AuthContext } from '@/auth/guards';
import type { MisSnapshot } from '@/lib/mis/model';
import { closeRuleApplies } from '@/lib/mis/close';
import { systemMonthReport } from './late-entries';
import { conflict, ensureMonth, MONTH, invalid, scopedBook, UUID } from './shared';

/**
 * MIS — the share link (owner, 2 Dec 2026: "share the analysis with the seniors in an interactive
 * page"). The owner's rules: anyone with the link may open it; one link per month; view and
 * download only; the person with MIS access passes the link on to their own seniors.
 *
 * Anyone who can open the book in the app may make, renew or revoke its month's link. A link shows
 * the month's latest published version (never a draft, never per-person pay), so a month that is
 * exported again needs no new link. Making a new link revokes the old one. A link lasts 90 days
 * unless revoked; each opening is logged.
 */

export const SHARE_DAYS = 90;
const TOKEN = /^[A-Za-z0-9_-]{20,64}$/;

export type { ShareLinkDto } from '@/lib/mis/wire';
import type { ShareLinkDto } from '@/lib/mis/wire';

const dto = (r: typeof misShareLinks.$inferSelect): ShareLinkDto => ({
  id: r.id,
  token: r.token,
  expiresAt: r.expiresAt ? r.expiresAt.toISOString() : null,
  viewCount: r.viewCount,
  lastViewedAt: r.lastViewedAt ? r.lastViewedAt.toISOString() : null,
  createdAt: r.createdAt.toISOString(),
});

const live = (r: { revokedAt: Date | null; expiresAt: Date | null }, now = new Date()) => !r.revokedAt && (!r.expiresAt || r.expiresAt > now);

async function monthRow(ctx: AuthContext, bookId: string, month: string) {
  if (!MONTH.test(month ?? '')) throw invalid('bad_month');
  const { book } = await scopedBook(ctx, bookId);
  return ensureMonth(book.id, month);
}

/** The month's live link, or null. */
export async function getShareLink(ctx: AuthContext, bookId: string, month: string): Promise<ShareLinkDto | null> {
  const m = await monthRow(ctx, bookId, month);
  const rows = await db
    .select()
    .from(misShareLinks)
    .where(and(eq(misShareLinks.monthId, m.id), isNull(misShareLinks.revokedAt)))
    .orderBy(desc(misShareLinks.createdAt))
    .limit(1);
  return rows[0] && live(rows[0]) ? dto(rows[0]) : null;
}

/** Makes the month's link (409 `not_published` until the month has a published version), revoking any earlier one. */
export async function createShareLink(ctx: AuthContext, bookId: string, month: string): Promise<ShareLinkDto> {
  const m = await monthRow(ctx, bookId, month);
  // A month under the close is shared as it stands (owner, 7 Dec 2026), so it needs no published version.
  if (!m.publishedVersionId && !closeRuleApplies(month)) throw conflict('not_published');
  const now = new Date();
  return db.transaction(async (tx) => {
    await tx
      .update(misShareLinks)
      .set({ revokedAt: now })
      .where(and(eq(misShareLinks.monthId, m.id), isNull(misShareLinks.revokedAt)));
    const [row] = await tx
      .insert(misShareLinks)
      .values({ bookId: m.bookId, monthId: m.id, token: randomBytes(24).toString('base64url'), expiresAt: new Date(now.getTime() + SHARE_DAYS * 86_400_000), createdBy: ctx.userId })
      .returning();
    return dto(row);
  });
}

/** Stops the month's link working. */
export async function revokeShareLink(ctx: AuthContext, bookId: string, month: string): Promise<void> {
  const m = await monthRow(ctx, bookId, month);
  await db
    .update(misShareLinks)
    .set({ revokedAt: new Date() })
    .where(and(eq(misShareLinks.monthId, m.id), isNull(misShareLinks.revokedAt)));
}

export type SharedMis = { snapshot: MisSnapshot; orgName: string; month: string; seq: number; publishedAt: string; expiresAt: string | null };

/**
 * SYSTEM (no AuthContext; the token is the permission): the month's latest published version
 * behind a live link, or null for an unknown, revoked or expired link or a month no longer
 * published. `log` records the opening (the page does; a download does not).
 */
export async function systemOpenShareLink(token: string, opts: { log?: boolean } = {}): Promise<SharedMis | null> {
  if (!TOKEN.test(token ?? '')) return null;
  const [link] = await db.select().from(misShareLinks).where(eq(misShareLinks.token, token)).limit(1);
  if (!link || !live(link)) return null;
  const [row] = await db
    .select({ month: misMonths.month, versionId: misMonths.publishedVersionId, orgName: misBooks.orgName, book: misBooks })
    .from(misMonths)
    .innerJoin(misBooks, eq(misBooks.id, misMonths.bookId))
    .where(eq(misMonths.id, link.monthId))
    .limit(1);
  if (!row) return null;
  const monthKey = String(row.month).slice(0, 7);
  // A month under the close shows its month report (src/lib/mis/close.ts); an earlier one its latest version.
  const report = closeRuleApplies(monthKey) ? await systemMonthReport(row.book, monthKey) : null;
  let v: { snapshot: MisSnapshot; seq: number; publishedAt: Date } | null = report ? { snapshot: report, seq: 0, publishedAt: new Date() } : null;
  if (!v) {
    if (!row.versionId || !UUID.test(row.versionId)) return null;
    const [found] = await db.select().from(misVersions).where(eq(misVersions.id, row.versionId)).limit(1);
    if (!found) return null;
    v = found;
  }
  if (opts.log) {
    const now = new Date();
    await db
      .update(misShareLinks)
      .set({ viewCount: sql`${misShareLinks.viewCount} + 1`, lastViewedAt: now })
      .where(eq(misShareLinks.id, link.id));
    await db.insert(misShareViews).values({ linkId: link.id, viewedAt: now });
  }
  return {
    snapshot: v.snapshot,
    orgName: row.orgName,
    month: monthKey,
    seq: v.seq,
    publishedAt: v.publishedAt.toISOString(),
    expiresAt: link.expiresAt ? link.expiresAt.toISOString() : null,
  };
}
