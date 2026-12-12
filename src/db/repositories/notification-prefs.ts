import 'server-only';

import { eq, inArray } from 'drizzle-orm';
import { db } from '@/db/client';
import { clientAccountMeta, notificationPrefs } from '@/db/schema';
import type { AuthContext } from '@/auth/guards';
import { isUuid } from '@/lib/slug';
import type { WhatsAppGatePrefs } from '@/lib/notify/prefs-gate';
import {
  DEFAULT_NOTIFICATION_PREFS,
  REMIND_DAYS,
  normalizeNotificationPrefsPatch,
  type RemindDays,
  type NotificationPrefs,
  type NotificationPrefsPatch,
} from '@/lib/client-portal/notification-prefs';

/**
 * NOTIFICATION PREFS + ACCOUNT META (client portal v7 — Settings page).
 *
 * >>> ACCESS CONTROL (Path A) <<<
 * Owner only: every read and write is keyed by `ctx.userId`; no
 * caller-supplied profile id exists. Locked email categories (docs, steps,
 * deadlines, timeline) are not stored at all — they are always on, and a
 * patch cannot switch them off (`normalizeNotificationPrefsPatch`).
 */

type Row = typeof notificationPrefs.$inferSelect;

/** The `email` jsonb key that holds the "All updates" choice for step pop-ups (milestone-only notifications). */
const ALL_STEP_POPUPS_KEY = 'allStepPopups';

function toPrefs(row: Row | undefined): NotificationPrefs {
  const d = DEFAULT_NOTIFICATION_PREFS;
  if (!row) {
    return { ...d, email: { ...d.email }, whatsapp: { ...d.whatsapp }, alerts: { ...d.alerts! }, stepPopups: 'milestones' };
  }
  const em = row.email ?? {};
  const wa = row.whatsapp ?? {};
  const pick = <T extends Record<string, boolean>>(def: T, src: Record<string, boolean>): T => {
    const out = { ...def };
    for (const k of Object.keys(def) as Array<keyof T>) {
      const v = src[k as string];
      if (typeof v === 'boolean') (out as Record<string, boolean>)[k as string] = v;
    }
    return out;
  };
  return {
    email: pick(d.email, em),
    whatsapp: pick(d.whatsapp, wa),
    quietHours: row.quietHours,
    quietStart: row.quietStart,
    quietEnd: row.quietEnd,
    // The role alerts live as keys in the email jsonb (P-627).
    alerts: pick(d.alerts!, em),
    remindDays: (REMIND_DAYS as readonly number[]).includes(row.remindDays ?? -1) ? (row.remindDays as RemindDays) : null,
    digestTime: row.digestTime ?? null,
    stepPopups: em[ALL_STEP_POPUPS_KEY] === true ? 'all' : 'milestones',
  };
}

export async function getOwnNotificationPrefs(ctx: AuthContext): Promise<NotificationPrefs> {
  const [row] = await db.select().from(notificationPrefs).where(eq(notificationPrefs.profileId, ctx.userId)).limit(1);
  return toPrefs(row);
}

export async function updateOwnNotificationPrefs(
  ctx: AuthContext,
  patch: NotificationPrefsPatch,
): Promise<NotificationPrefs> {
  const clean = normalizeNotificationPrefsPatch(patch);
  const current = await getOwnNotificationPrefs(ctx);
  const next: NotificationPrefs = {
    ...current,
    email: { ...current.email, ...(clean.email ?? {}) },
    whatsapp: { ...current.whatsapp, ...(clean.whatsapp ?? {}) },
    quietHours: clean.quietHours ?? current.quietHours,
    quietStart: clean.quietStart ?? current.quietStart,
    quietEnd: clean.quietEnd ?? current.quietEnd,
    alerts: { ...current.alerts!, ...(clean.alerts ?? {}) },
    remindDays: clean.remindDays !== undefined ? clean.remindDays : current.remindDays ?? null,
    digestTime: clean.digestTime !== undefined ? clean.digestTime : current.digestTime ?? null,
    stepPopups: clean.stepPopups ?? current.stepPopups ?? 'milestones',
  };
  // The email jsonb holds the optional categories, the role alerts and the step pop-up choice side by side.
  const emailStore = { ...next.email, ...next.alerts, [ALL_STEP_POPUPS_KEY]: next.stepPopups === 'all' };
  const now = new Date();
  await db
    .insert(notificationPrefs)
    .values({
      profileId: ctx.userId,
      email: emailStore,
      whatsapp: next.whatsapp,
      quietHours: next.quietHours,
      quietStart: next.quietStart,
      quietEnd: next.quietEnd,
      remindDays: next.remindDays ?? null,
      digestTime: next.digestTime ?? null,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: notificationPrefs.profileId,
      set: {
        email: emailStore,
        whatsapp: next.whatsapp,
        quietHours: next.quietHours,
        quietStart: next.quietStart,
        quietEnd: next.quietEnd,
        remindDays: next.remindDays ?? null,
        digestTime: next.digestTime ?? null,
        updatedAt: now,
      },
    });
  return next;
}

/**
 * SYSTEM READER — background WhatsApp job (documented deviation, G-25).
 *
 * The job runs after the request that queued it, so there is no session. It
 * reads one person's WhatsApp categories and quiet hours, keyed by the queued
 * recipient id, and nothing else. A person who never saved preferences gets the
 * defaults the Settings page shows them (quiet hours on, 21:00 to 08:00).
 */
export async function systemGetWhatsAppGatePrefs(profileId: string): Promise<WhatsAppGatePrefs | null> {
  const id = profileId.trim();
  if (!id || !isUuid(id)) return null;
  const [row] = await db.select().from(notificationPrefs).where(eq(notificationPrefs.profileId, id)).limit(1);
  const prefs = toPrefs(row);
  return {
    whatsapp: prefs.whatsapp,
    quietHours: prefs.quietHours,
    quietStart: prefs.quietStart,
    quietEnd: prefs.quietEnd,
    tz: row?.tz || 'Asia/Kolkata',
  };
}

/**
 * SYSTEM READER — the step fan-out (`notifyEngagementEvent`), which runs after the request.
 * Of the listed people, the ones who chose "All updates" for step pop-ups. Everyone else,
 * including a person with no saved row, keeps the default "Milestones only". Keyed by the
 * recipient ids the fan-out already resolved, nothing else.
 */
export async function systemAllStepPopupProfileIds(profileIds: string[]): Promise<Set<string>> {
  const ids = [...new Set(profileIds.map((id) => id.trim()).filter((id) => isUuid(id)))];
  const out = new Set<string>();
  if (ids.length === 0) return out;
  const rows = await db
    .select({ profileId: notificationPrefs.profileId, email: notificationPrefs.email })
    .from(notificationPrefs)
    .where(inArray(notificationPrefs.profileId, ids));
  for (const r of rows) {
    if (r.email?.[ALL_STEP_POPUPS_KEY] === true) out.add(r.profileId);
  }
  return out;
}

/** When the caller last changed their password (null = never through the portal). */
export async function getOwnPasswordChangedAt(ctx: AuthContext): Promise<string | null> {
  const [row] = await db
    .select({ at: clientAccountMeta.passwordChangedAt })
    .from(clientAccountMeta)
    .where(eq(clientAccountMeta.profileId, ctx.userId))
    .limit(1);
  return row?.at ? row.at.toISOString() : null;
}

export async function stampOwnPasswordChanged(ctx: AuthContext): Promise<string> {
  const now = new Date();
  await db
    .insert(clientAccountMeta)
    .values({ profileId: ctx.userId, passwordChangedAt: now, updatedAt: now })
    .onConflictDoUpdate({ target: clientAccountMeta.profileId, set: { passwordChangedAt: now, updatedAt: now } });
  return now.toISOString();
}

/**
 * SYSTEM READER — the compliance nudge job (no session). Each listed person's own reminder
 * days (7, 3 or 1); a person with no choice, or no saved row, is left out and gets the firm
 * default. Keyed by the recipient ids the job already resolved, nothing else.
 */
export async function systemGetRemindDays(profileIds: string[]): Promise<Map<string, number>> {
  const ids = [...new Set(profileIds.map((id) => id.trim()).filter((id) => isUuid(id)))];
  const out = new Map<string, number>();
  if (ids.length === 0) return out;
  const rows = await db
    .select({ profileId: notificationPrefs.profileId, remindDays: notificationPrefs.remindDays })
    .from(notificationPrefs)
    .where(inArray(notificationPrefs.profileId, ids));
  for (const r of rows) {
    if (r.remindDays != null && (REMIND_DAYS as readonly number[]).includes(r.remindDays)) out.set(r.profileId, r.remindDays);
  }
  return out;
}
