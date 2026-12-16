import 'server-only';
import { and, desc, eq, inArray, isNull, lte, ne, or, sql } from 'drizzle-orm';
import type { AuthContext } from '@/auth/guards';
import { db } from '@/db/client';
import { isDemoScope } from '@/db/demo-scope';
import { engagements, misBooks, sharepointMirrors, type SharepointMirrorDetail, type SharepointMirrorStatus } from '@/db/schema';
import { assertEngagementAccess } from '@/db/repositories/engagements/read';
import { SHAREPOINT_MIRROR_AREAS, type SharepointMirrorArea } from '@/data/sharepoint-upload-map';
import { isStaffRole } from '@/lib/auth';

/**
 * The SharePoint upload mirror's outbox (Dec 2026, docs/context/notes/sharepoint.md "Upload mirror").
 *
 * An upload place calls `enqueueSharepointMirror` after it stores a file. The caller must already
 * have reached the project; this checks that again and quietly does nothing for a demo login, the
 * demo database or a project out of reach, because the mirror must never fail an upload.
 *
 * Staff read a project's mirror status and retry its failed rows. The job uses the `system*`
 * functions, which take no context because they run after the request, as the app itself.
 */

/** Tries before a row is marked failed and waits for a person to press Retry. */
export const MIRROR_MAX_ATTEMPTS = 5;
/** How long a claimed row is held before another run may take it (a crash mid-upload). */
export const MIRROR_LEASE_MS = 10 * 60 * 1000;

export interface EnqueueMirrorInput {
  /** The project, as an app id, a slug or the db uuid. */
  engagementId: string;
  area: SharepointMirrorArea;
  /** The bucket-qualified key, exactly as passed to putObject. */
  s3Key: string;
  fileName: string;
  contentType?: string | null;
  sizeBytes?: number | null;
  sha256?: string | null;
  label?: string | null;
  /** The date that picks the year and month folders (a filing's due date, a meeting date). */
  periodDate?: Date | string | null;
  detail?: SharepointMirrorDetail | null;
}

function dateOnly(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
}

/**
 * Adds one upload to the outbox. Answers the row's id and the project's db id, or null when nothing
 * was queued (demo, out of reach, already queued). Never throws.
 */
export async function enqueueSharepointMirror(ctx: AuthContext, input: EnqueueMirrorInput): Promise<{ id: string; engagementId: string } | null> {
  try {
    if (ctx.demo || (await isDemoScope())) return null;
    if (!SHAREPOINT_MIRROR_AREAS.includes(input.area)) return null;
    if (!input.s3Key || !input.fileName) return null;
    const access = await assertEngagementAccess(ctx, input.engagementId);
    if (!access.ok || access.row.isDemo) return null;
    const [row] = await db
      .insert(sharepointMirrors)
      .values({
        engagementId: access.dbId,
        area: input.area,
        s3Key: input.s3Key.slice(0, 1000),
        fileName: input.fileName.slice(0, 300),
        contentType: input.contentType?.slice(0, 200) ?? null,
        sizeBytes: input.sizeBytes ?? null,
        sha256: input.sha256 ?? null,
        label: input.label?.trim().slice(0, 120) || null,
        periodDate: dateOnly(input.periodDate),
        detail: input.detail ?? null,
        queuedBy: ctx.userId || null,
      })
      .onConflictDoNothing()
      .returning({ id: sharepointMirrors.id });
    return row ? { id: row.id, engagementId: access.dbId } : null;
  } catch (error) {
    console.error('[sharepoint-mirror] queue failed', error instanceof Error ? error.message.slice(0, 200) : error);
    return null;
  }
}

export interface MirrorStatusRow {
  id: string;
  area: string;
  fileName: string;
  status: SharepointMirrorStatus;
  targetPath: string | null;
  webUrl: string | null;
  error: string | null;
  updatedAt: Date;
}

export interface MirrorSummary {
  counts: Record<SharepointMirrorStatus, number>;
  recent: MirrorStatusRow[];
}

function assertStaff(ctx: AuthContext): void {
  if (!isStaffRole(ctx.role)) throw new Error('not permitted');
}

/** What the mirror did for one project: counts by status and the latest rows. Staff only. */
export async function sharepointMirrorSummary(ctx: AuthContext, engagementId: string, limit = 20): Promise<MirrorSummary> {
  assertStaff(ctx);
  const access = await assertEngagementAccess(ctx, engagementId);
  if (!access.ok) throw new Error('Engagement not found or not permitted');
  const counts: Record<SharepointMirrorStatus, number> = { queued: 0, done: 0, needs_folder: 0, failed: 0, skipped: 0 };
  const grouped = await db
    .select({ status: sharepointMirrors.status, n: sql<number>`count(*)::int` })
    .from(sharepointMirrors)
    .where(eq(sharepointMirrors.engagementId, access.dbId))
    .groupBy(sharepointMirrors.status);
  for (const g of grouped) counts[g.status] = Number(g.n);
  const recent = await db
    .select({
      id: sharepointMirrors.id,
      area: sharepointMirrors.area,
      fileName: sharepointMirrors.fileName,
      status: sharepointMirrors.status,
      targetPath: sharepointMirrors.targetPath,
      webUrl: sharepointMirrors.webUrl,
      error: sharepointMirrors.error,
      updatedAt: sharepointMirrors.updatedAt,
    })
    .from(sharepointMirrors)
    .where(eq(sharepointMirrors.engagementId, access.dbId))
    .orderBy(desc(sharepointMirrors.updatedAt))
    .limit(Math.min(Math.max(limit, 1), 100));
  return { counts, recent };
}

/** Puts a project's failed and needs-folder rows back in the queue. Staff only. Answers their ids. */
export async function retrySharepointMirrors(ctx: AuthContext, engagementId: string): Promise<string[]> {
  assertStaff(ctx);
  if (ctx.demo) return [];
  const access = await assertEngagementAccess(ctx, engagementId);
  if (!access.ok) throw new Error('Engagement not found or not permitted');
  const rows = await db
    .update(sharepointMirrors)
    .set({ status: 'queued', attempts: 0, nextAttemptAt: null, error: null, updatedAt: new Date() })
    .where(and(eq(sharepointMirrors.engagementId, access.dbId), inArray(sharepointMirrors.status, ['failed', 'needs_folder'])))
    .returning({ id: sharepointMirrors.id });
  return rows.map((r) => r.id);
}

// ── The job's side ─────────────────────────────────────────────────────────────────────────────

export type MirrorJobRow = typeof sharepointMirrors.$inferSelect;

export interface MirrorJobProject {
  companyName: string;
  isDemo: boolean;
  driveId: string | null;
  folderId: string | null;
  folderName: string | null;
}

/**
 * Takes a queued row that is due, for one run. The claim counts a try and holds the row for the
 * lease, so two runs never upload the same row and a crash frees it later. Null when not due.
 */
export async function systemClaimMirror(id: string, now: Date = new Date()): Promise<{ row: MirrorJobRow; project: MirrorJobProject } | null> {
  const [row] = await db
    .update(sharepointMirrors)
    .set({ attempts: sql`${sharepointMirrors.attempts} + 1`, nextAttemptAt: new Date(now.getTime() + MIRROR_LEASE_MS), updatedAt: now })
    .where(
      and(
        eq(sharepointMirrors.id, id),
        eq(sharepointMirrors.status, 'queued'),
        or(isNull(sharepointMirrors.nextAttemptAt), lte(sharepointMirrors.nextAttemptAt, now)),
      ),
    )
    .returning();
  if (!row) return null;
  const [project] = await db
    .select({
      companyName: engagements.companyName,
      isDemo: engagements.isDemo,
      driveId: engagements.sharepointDriveId,
      folderId: engagements.sharepointFolderId,
      folderName: engagements.sharepointFolderName,
    })
    .from(engagements)
    .where(eq(engagements.id, row.engagementId))
    .limit(1);
  if (!project) return null;
  return { row, project };
}

export async function systemMirrorDone(
  id: string,
  out: { targetPath: string; driveId: string; itemId: string; webUrl: string | null; sha256?: string | null; duplicateOf?: string },
): Promise<void> {
  const now = new Date();
  await db
    .update(sharepointMirrors)
    .set({
      status: 'done',
      targetPath: out.targetPath.slice(0, 1000),
      driveId: out.driveId,
      itemId: out.itemId,
      webUrl: out.webUrl,
      ...(out.sha256 ? { sha256: out.sha256 } : {}),
      ...(out.duplicateOf ? { detail: sql`coalesce(${sharepointMirrors.detail}, '{}'::jsonb) || ${JSON.stringify({ duplicateOf: out.duplicateOf })}::jsonb` } : {}),
      error: null,
      nextAttemptAt: null,
      doneAt: now,
      updatedAt: now,
    })
    .where(eq(sharepointMirrors.id, id));
}

/** Parks a row until a person links the project's SharePoint folder and presses Retry. */
export async function systemMirrorNeedsFolder(id: string, reason: string): Promise<void> {
  await db
    .update(sharepointMirrors)
    .set({ status: 'needs_folder', error: reason.slice(0, 300), nextAttemptAt: null, updatedAt: new Date() })
    .where(eq(sharepointMirrors.id, id));
}

export async function systemMirrorSkipped(id: string, reason: string): Promise<void> {
  await db
    .update(sharepointMirrors)
    .set({ status: 'skipped', error: reason.slice(0, 300), nextAttemptAt: null, updatedAt: new Date() })
    .where(eq(sharepointMirrors.id, id));
}

/** The wait before the next try: 1, 4, 16, 64 minutes. */
export function mirrorBackoffMs(attempts: number): number {
  return 60_000 * 4 ** Math.max(0, Math.min(attempts - 1, 4));
}

/** Records a failed try. The row waits for its next try, or is failed after the last one. */
export async function systemMirrorRetryLater(id: string, attempts: number, error: string, now: Date = new Date()): Promise<SharepointMirrorStatus> {
  const last = attempts >= MIRROR_MAX_ATTEMPTS;
  await db
    .update(sharepointMirrors)
    .set({
      status: last ? 'failed' : 'queued',
      error: error.slice(0, 300),
      nextAttemptAt: last ? null : new Date(now.getTime() + mirrorBackoffMs(attempts)),
      updatedAt: now,
    })
    .where(eq(sharepointMirrors.id, id));
  return last ? 'failed' : 'queued';
}

/** A copy of the same bytes already saved in the same folder for the project, other than this row. */
export async function systemFindMirroredCopy(
  engagementId: string,
  sha256: string,
  folder: string,
  excludeId: string,
): Promise<{ id: string; driveId: string; itemId: string; webUrl: string | null; targetPath: string } | null> {
  const rows = await db
    .select({
      id: sharepointMirrors.id,
      driveId: sharepointMirrors.driveId,
      itemId: sharepointMirrors.itemId,
      webUrl: sharepointMirrors.webUrl,
      targetPath: sharepointMirrors.targetPath,
    })
    .from(sharepointMirrors)
    .where(
      and(
        eq(sharepointMirrors.engagementId, engagementId),
        eq(sharepointMirrors.sha256, sha256),
        eq(sharepointMirrors.status, 'done'),
        ne(sharepointMirrors.id, excludeId),
      ),
    )
    .limit(20);
  const hit = rows.find((r) => r.driveId && r.itemId && r.targetPath && r.targetPath.slice(0, r.targetPath.lastIndexOf('/')) === folder);
  return hit ? { id: hit.id, driveId: hit.driveId!, itemId: hit.itemId!, webUrl: hit.webUrl, targetPath: hit.targetPath! } : null;
}

/**
 * Links the project's SharePoint client folder when the job found exactly one match by name, as
 * Ask VCFO does on its first fetch. A folder a person already linked is never replaced.
 */
export async function systemLinkClientFolder(engagementId: string, link: { driveId: string; folderId: string; folderName: string }): Promise<void> {
  await db
    .update(engagements)
    .set({ sharepointDriveId: link.driveId, sharepointFolderId: link.folderId, sharepointFolderName: link.folderName.slice(0, 300), updatedAt: new Date() })
    .where(and(eq(engagements.id, engagementId), isNull(engagements.sharepointFolderId)));
}

/** Queued rows that are due, oldest first, for the sweep (one project when given). */
export async function systemDueMirrors(limit = 50, engagementId?: string, now: Date = new Date()): Promise<string[]> {
  const rows = await db
    .select({ id: sharepointMirrors.id })
    .from(sharepointMirrors)
    .where(
      and(
        eq(sharepointMirrors.status, 'queued'),
        or(isNull(sharepointMirrors.nextAttemptAt), lte(sharepointMirrors.nextAttemptAt, now)),
        engagementId ? eq(sharepointMirrors.engagementId, engagementId) : undefined,
      ),
    )
    .orderBy(sharepointMirrors.createdAt)
    .limit(Math.min(Math.max(limit, 1), 200));
  return rows.map((r) => r.id);
}

/** System: the project an MIS book belongs to, or null. Used to place the book's uploads. */
export async function systemMisBookEngagementId(bookId: string): Promise<string | null> {
  const [book] = await db.select({ engagementId: misBooks.engagementId }).from(misBooks).where(eq(misBooks.id, bookId)).limit(1);
  return book?.engagementId ?? null;
}
