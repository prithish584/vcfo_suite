import 'server-only';
import { and, asc, eq, inArray, isNull, lte } from 'drizzle-orm';
import { db } from '@/db/client';
import { notificationHolds } from '@/db/schema';

/**
 * QUIET-HOURS HOLDS REPOSITORY (owner answer Q10). System only: there is no AuthContext because
 * nobody reads or writes a hold from a request. The send paths (`sendEmail` and
 * `queueWhatsAppSend`) write a hold when quiet hours hold a notice; the 9 AM morning digest job
 * claims each address's pending holds, sends one email, then releases them.
 *
 * Idempotent by design: a claim stamps `digest_day`, a release stamps `released_at`, and only
 * rows with no `released_at` are ever claimed. A failed send un-claims its rows, so the next
 * digest carries them. The one window for a repeat is a crash between the send and the release.
 */

export type HoldChannel = 'email' | 'whatsapp';

export interface RecordHoldInput {
  toAddress: string;
  recipientProfileId?: string | null;
  channel: HoldChannel;
  purpose: string;
  title: string;
  summary?: string | null;
  heldAt?: Date;
}

export interface HeldNotice {
  id: string;
  channel: HoldChannel;
  purpose: string;
  title: string;
  summary: string | null;
  heldAt: string;
}

const clean = (address: string) => address.trim().toLowerCase();

/** Write one hold per address. Addresses are lower-cased and de-duplicated; blanks are dropped. */
export async function systemRecordNotificationHolds(inputs: RecordHoldInput[]): Promise<number> {
  const seen = new Set<string>();
  const rows = [];
  for (const input of inputs) {
    const to = clean(input.toAddress ?? '');
    if (!to || !to.includes('@')) continue;
    const key = `${to}|${input.channel}|${input.purpose}|${input.title}`;
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push({
      toAddress: to,
      recipientProfileId: input.recipientProfileId ?? null,
      channel: input.channel,
      purpose: input.purpose.slice(0, 120),
      title: input.title.trim().slice(0, 300) || input.purpose,
      summary: input.summary?.trim() ? input.summary.trim().slice(0, 240) : null,
      ...(input.heldAt ? { heldAt: input.heldAt } : {}),
    });
  }
  if (rows.length === 0) return 0;
  await db.insert(notificationHolds).values(rows);
  return rows.length;
}

/** The addresses with holds not yet released, held at or before `before`. */
export async function systemPendingHoldAddresses(before: Date): Promise<string[]> {
  const rows = await db
    .selectDistinct({ toAddress: notificationHolds.toAddress })
    .from(notificationHolds)
    .where(and(isNull(notificationHolds.releasedAt), lte(notificationHolds.heldAt, before)))
    .orderBy(asc(notificationHolds.toAddress));
  return rows.map((r) => r.toAddress);
}

/**
 * Claim one address's pending holds for the digest of `day` (stamps `digest_day`). Returns the
 * claimed rows, oldest first. A row claimed by an earlier run that never released it is claimed
 * again, so a retry after a failure still carries it.
 */
export async function systemClaimHoldsForDigest(toAddress: string, day: string, before: Date): Promise<HeldNotice[]> {
  const rows = await db
    .update(notificationHolds)
    .set({ digestDay: day })
    .where(
      and(
        eq(notificationHolds.toAddress, clean(toAddress)),
        isNull(notificationHolds.releasedAt),
        lte(notificationHolds.heldAt, before),
      ),
    )
    .returning();
  return rows
    .map((r) => ({
      id: r.id,
      channel: (r.channel === 'whatsapp' ? 'whatsapp' : 'email') as HoldChannel,
      purpose: r.purpose,
      title: r.title,
      summary: r.summary ?? null,
      heldAt: r.heldAt instanceof Date ? r.heldAt.toISOString() : String(r.heldAt),
    }))
    .sort((a, b) => (a.heldAt < b.heldAt ? -1 : a.heldAt > b.heldAt ? 1 : 0));
}

/** The digest went out (or was skipped on purpose): these holds are done. */
export async function systemReleaseHolds(ids: string[], at: Date = new Date()): Promise<number> {
  if (ids.length === 0) return 0;
  const rows = await db
    .update(notificationHolds)
    .set({ releasedAt: at })
    .where(and(inArray(notificationHolds.id, ids), isNull(notificationHolds.releasedAt)))
    .returning({ id: notificationHolds.id });
  return rows.length;
}

/** The digest send failed: give the rows back so the next digest carries them. */
export async function systemUnclaimHolds(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await db
    .update(notificationHolds)
    .set({ digestDay: null })
    .where(and(inArray(notificationHolds.id, ids), isNull(notificationHolds.releasedAt)));
}
