import 'server-only';
import { and, desc, eq, gte, inArray, isNull, lt } from 'drizzle-orm';
import { db } from '@/db/client';
import { notifications, profiles } from '@/db/schema';
import type { AuthContext } from '@/auth/guards';
import { isAdminOrManager } from '@/lib/auth';
import type {
  AppNotification,
  NotificationKind,
} from '@/lib/checklist/checklist-notifications';
import {
  NOTIFICATION_HISTORY_LIMIT,
  NOTIFICATION_INBOX_LIMIT,
} from '@/lib/notifications/notification-dismiss';
import { parseNotificationDetail, parseNotificationRecipients } from '@/lib/notifications/notification-detail';

/**
 * NOTIFICATIONS REPOSITORY — replaces vcfo.notifications localStorage.
 *
 * Access: each user only sees/updates their own rows (user_id = ctx.userId).
 * Extra AppNotification fields are JSON-encoded in `description` for round-trip, including the
 * sender (`actorId`, `actorName`, C-759): `createNotification` stamps the caller, fan-outs pass it.
 * Clear/dismiss sets dismissed_at (inbox hide). History lists all rows including
 * dismissed. Destroying rows is not part of the bell/history product: only the one-year
 * retention job deletes, through `systemDeleteNotificationsOlderThan` (owner answer Q13).
 */

type Row = typeof notifications.$inferSelect;

type StoredPayload = {
  body?: string;
  kind?: NotificationKind;
  engagementId?: string;
  companyName?: string;
  itemId?: string;
  href?: string;
  actorId?: string;
  actorName?: string;
  /** A progress update that does not pop up (milestone-only notifications). */
  quiet?: boolean;
  /** The pop-up's detail (phase, step, from → to, reason, due date); see `AppNotification.detail`. */
  detail?: unknown;
  /** Sent rows: every address. */
  recipients?: unknown;
};

/**
 * The JSON payload of `description`, or a plain-text body for a row written as text. Any JSON
 * object counts as a payload, so the raw JSON never becomes the body (BUG-06).
 */
export function parseNotificationPayload(description: string | null): StoredPayload & { body: string } {
  if (!description) return { body: '' };
  const text = description.trim();
  if (text.startsWith('{')) {
    try {
      const parsed = JSON.parse(text) as StoredPayload;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return { ...parsed, body: typeof parsed.body === 'string' ? parsed.body : '' };
      }
    } catch {
      /* plain text body */
    }
  }
  return { body: description };
}

function encodePayload(n: Omit<AppNotification, 'id' | 'read' | 'createdAt' | 'dismissedAt'> & { body: string }): string {
  return JSON.stringify({
    body: n.body,
    kind: n.kind,
    engagementId: n.engagementId,
    companyName: n.companyName,
    itemId: n.itemId,
    href: n.href,
    actorId: n.actorId || undefined,
    actorName: n.actorName?.trim() || undefined,
    quiet: n.quiet ? true : undefined,
    detail: parseNotificationDetail(n.detail),
    recipients: parseNotificationRecipients(n.recipients),
  } satisfies StoredPayload);
}

/** Exported for tests. */
export function toAppNotification(row: Pick<Row, 'id' | 'title' | 'description' | 'status' | 'createdAt' | 'dismissedAt'>): AppNotification {
  const payload = parseNotificationPayload(row.description);
  const detail = parseNotificationDetail(payload.detail);
  const recipients = parseNotificationRecipients(payload.recipients);
  return {
    id: row.id,
    kind: payload.kind ?? 'checklist.deliver',
    title: row.title,
    // BUG-06: an empty body shows the title, never the stored JSON.
    body: payload.body.trim() || row.title,
    engagementId: payload.engagementId ?? '',
    companyName: payload.companyName ?? '',
    itemId: payload.itemId,
    href: payload.href ?? '#',
    createdAt: row.createdAt.toISOString(),
    read: row.status === 'read',
    dismissedAt: row.dismissedAt ? row.dismissedAt.toISOString() : null,
    ...(payload.actorName ? { actorId: payload.actorId, actorName: payload.actorName } : {}),
    ...(payload.quiet === true ? { quiet: true } : {}),
    ...(detail ? { detail } : {}),
    ...(recipients ? { recipients } : {}),
  };
}

export async function listNotifications(
  ctx: AuthContext,
  opts?: { includeDismissed?: boolean; limit?: number },
): Promise<AppNotification[]> {
  const includeDismissed = opts?.includeDismissed === true;
  const limit =
    opts?.limit ?? (includeDismissed ? NOTIFICATION_HISTORY_LIMIT : NOTIFICATION_INBOX_LIMIT);
  const where = includeDismissed
    ? eq(notifications.userId, ctx.userId)
    : and(eq(notifications.userId, ctx.userId), isNull(notifications.dismissedAt));
  const rows = await db
    .select()
    .from(notifications)
    .where(where)
    .orderBy(desc(notifications.createdAt))
    .limit(limit);
  return rows.map(toAppNotification);
}

/** Cheap inbox signal for the 4s live poll — no description JSON. */
export async function getNotificationInboxHead(ctx: AuthContext): Promise<{
  latestId: string | null;
  unreadCount: number;
  count: number;
}> {
  const rows = await db
    .select({
      id: notifications.id,
      status: notifications.status,
    })
    .from(notifications)
    .where(and(eq(notifications.userId, ctx.userId), isNull(notifications.dismissedAt)))
    .orderBy(desc(notifications.createdAt))
    .limit(NOTIFICATION_INBOX_LIMIT);

  let unreadCount = 0;
  for (const row of rows) {
    if (row.status === 'unread') unreadCount += 1;
  }
  return {
    latestId: rows[0]?.id ?? null,
    unreadCount,
    count: rows.length,
  };
}

export async function createNotification(
  ctx: AuthContext,
  input: Omit<AppNotification, 'id' | 'read' | 'createdAt'> & { userId?: string },
): Promise<AppNotification> {
  // Super admin, admin and manager may create notifications for another user; otherwise force self.
  const userId =
    isAdminOrManager(ctx.role) && input.userId
      ? input.userId
      : ctx.userId;

  const [row] = await db
    .insert(notifications)
    .values({
      userId,
      title: input.title,
      // The caller is the sender unless it names someone else.
      description: encodePayload({ ...input, actorId: input.actorId ?? ctx.userId, actorName: input.actorName ?? ctx.name }),
      status: 'unread',
    })
    .returning();
  return toAppNotification(row);
}

export async function createNotifications(
  ctx: AuthContext,
  items: Array<Omit<AppNotification, 'id' | 'read' | 'createdAt'>>,
): Promise<AppNotification[]> {
  if (items.length === 0) return [];
  const inserted = await db
    .insert(notifications)
    .values(
      items.map((input) => ({
        userId: ctx.userId,
        title: input.title,
        description: encodePayload(input),
        status: 'unread' as const,
      })),
    )
    .returning();
  return inserted.map(toAppNotification);
}

/**
 * System fan-out: insert notifications for arbitrary user ids after a process event.
 * Call only from server-side notifiers (after the mutation already authorized access).
 */
export async function createNotificationsForUsers(
  items: Array<Omit<AppNotification, 'id' | 'read' | 'createdAt'> & { userId: string }>,
): Promise<AppNotification[]> {
  if (items.length === 0) return [];
  const inserted = await db
    .insert(notifications)
    .values(
      items.map((input) => ({
        userId: input.userId,
        title: input.title,
        description: encodePayload(input),
        status: 'unread' as const,
      })),
    )
    .returning();
  return inserted.map(toAppNotification);
}

/**
 * System read: the notifications some users received since a time, newest first. For jobs that
 * rate-limit their own sends (the field ask reminders read their last bell). Jobs only.
 */
export async function systemRecentNotificationsForUsers(userIds: string[], since: Date): Promise<AppNotification[]> {
  if (userIds.length === 0) return [];
  const rows = await db
    .select()
    .from(notifications)
    .where(and(inArray(notifications.userId, userIds), gte(notifications.createdAt, since)))
    .orderBy(desc(notifications.createdAt))
    .limit(200);
  return rows.map(toAppNotification);
}

export async function markNotificationRead(
  ctx: AuthContext,
  id: string,
): Promise<AppNotification | null> {
  const [row] = await db
    .update(notifications)
    .set({ status: 'read' })
    .where(and(eq(notifications.id, id), eq(notifications.userId, ctx.userId)))
    .returning();
  return row ? toAppNotification(row) : null;
}

export async function markAllNotificationsRead(ctx: AuthContext): Promise<number> {
  const rows = await db
    .update(notifications)
    .set({ status: 'read' })
    .where(
      and(
        eq(notifications.userId, ctx.userId),
        eq(notifications.status, 'unread'),
        isNull(notifications.dismissedAt),
      ),
    )
    .returning({ id: notifications.id });
  return rows.length;
}

/** Hide from the bell inbox. Does not delete. Other users' ids are ignored. */
export async function dismissNotifications(
  ctx: AuthContext,
  ids: string[],
): Promise<AppNotification[]> {
  if (ids.length === 0) return [];
  const rows = await db
    .update(notifications)
    .set({ dismissedAt: new Date() })
    .where(
      and(
        eq(notifications.userId, ctx.userId),
        inArray(notifications.id, ids),
        isNull(notifications.dismissedAt),
      ),
    )
    .returning();
  return rows.map(toAppNotification);
}

/** Put dismissed rows back in the inbox. Scoped to self. */
export async function restoreNotifications(
  ctx: AuthContext,
  items: AppNotification[] | string[],
): Promise<AppNotification[]> {
  if (items.length === 0) return [];
  const ids = items.map((item) => (typeof item === 'string' ? item : item.id));
  const rows = await db
    .update(notifications)
    .set({ dismissedAt: null })
    .where(and(eq(notifications.userId, ctx.userId), inArray(notifications.id, ids)))
    .returning();
  return rows.map(toAppNotification);
}

/**
 * SYSTEM: whether this user is a client. Used by the after-response email step so a client's
 * own action never leaves an "Email sent" row (with staff addresses) in the client's bell
 * (BUG-16 of the 12 Dec 2026 walkthrough). Unknown ids count as not a client.
 */
export async function systemIsClientUser(userId: string): Promise<boolean> {
  const [row] = await db.select({ role: profiles.role }).from(profiles).where(eq(profiles.id, userId)).limit(1);
  return row?.role === 'client';
}

/** Notification history is kept for one year (owner answer Q13, 12 Dec 2026). */
export const NOTIFICATION_RETENTION_DAYS = 365;

/** Rows deleted per statement, so one run never holds a long lock on the table. */
export const NOTIFICATION_RETENTION_BATCH = 1000;

/** The cut-off: rows created before this are older than the retention period. */
export function notificationRetentionCutoff(now: Date, days: number = NOTIFICATION_RETENTION_DAYS): Date {
  return new Date(now.getTime() - days * 86_400_000);
}

/**
 * SYSTEM (retention job only): delete bell rows created before `cutoff`, in batches of
 * `batchSize`, until none is left or `maxBatches` ran. Only the `notifications` table is touched;
 * nothing else is deleted. Returns how many rows went.
 */
export async function systemDeleteNotificationsOlderThan(
  cutoff: Date,
  opts: { batchSize?: number; maxBatches?: number } = {},
): Promise<{ deleted: number; batches: number; more: boolean }> {
  const batchSize = Math.max(1, Math.min(opts.batchSize ?? NOTIFICATION_RETENTION_BATCH, 10_000));
  const maxBatches = Math.max(1, opts.maxBatches ?? 200);
  let deleted = 0;
  let batches = 0;
  while (batches < maxBatches) {
    const ids = await db
      .select({ id: notifications.id })
      .from(notifications)
      .where(lt(notifications.createdAt, cutoff))
      .limit(batchSize);
    if (ids.length === 0) return { deleted, batches, more: false };
    const gone = await db
      .delete(notifications)
      .where(and(inArray(notifications.id, ids.map((r) => r.id)), lt(notifications.createdAt, cutoff)))
      .returning({ id: notifications.id });
    deleted += gone.length;
    batches += 1;
    if (ids.length < batchSize) return { deleted, batches, more: false };
  }
  return { deleted, batches, more: true };
}
