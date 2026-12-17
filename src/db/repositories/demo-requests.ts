import 'server-only';

import { and, desc, eq, gte, isNotNull } from 'drizzle-orm';
import { db } from '@/db/client';
import { demoRequests, firmSettings } from '@/db/schema';
import type { AuthContext } from '@/auth/guards';
import { holdsBox } from '@/lib/access/effective';
import type { DemoRequest } from '@/lib/growth/demo-request';

/**
 * DEMO REQUESTS — the public "Book a demo" form (G-30).
 *
 * The allowed exceptions to "every repository function takes an AuthContext" run for anonymous
 * visitors:
 * - `insertPublicDemoRequest` (`app/api/public/demo-request/route.ts`) only inserts a new row
 *   with the fields the form sends; the route validates with zod, drops honeypot hits and
 *   rate-limits by IP.
 * - `systemBookedDemoSlots` returns booked slot times only, never who booked them.
 * - `systemDemoHolidayDates` returns the firm's holiday dates only (Firm settings > Holidays),
 *   so no demo is offered on one.
 * - `systemDemoRequestForLink` and `systemSetDemoSlot` read and move one request's slot, and
 *   run only after the route has verified the signed booking link that names that request
 *   (`src/lib/growth/demo-booking-link.ts`).
 *
 * A slot can be booked once: a unique index on `slot_start` refuses a second booking, which
 * these functions report as `slot_taken`.
 *
 * Every read and every other write needs the Growth box (`growth.view` / `growth.edit`, Zoho
 * profiles Z4; the super admin always has it), and is refused before the first query.
 */

export type { DemoRequest };

function assertSuper(ctx: AuthContext, action: 'view' | 'edit' = 'view'): void {
  // The super admin, or anyone whose profile has the Growth box (Z4).
  if (!holdsBox(ctx, `growth.${action}`)) {
    throw new Error('Only the super admin may read demo requests');
  }
}

function toDemoRequest(r: typeof demoRequests.$inferSelect): DemoRequest {
  return {
    id: r.id,
    name: r.name,
    email: r.email,
    company: r.company,
    phone: r.phone,
    message: r.message,
    prospectId: r.prospectId,
    slotStart: r.slotStart ? r.slotStart.toISOString() : null,
    createdAt: r.createdAt.toISOString(),
  };
}

/** True for Postgres' unique violation, which here means the slot is already booked. */
function isUniqueViolation(err: unknown): boolean {
  const e = err as { code?: unknown; cause?: { code?: unknown }; message?: unknown } | null;
  return e?.code === '23505' || e?.cause?.code === '23505' || (typeof e?.message === 'string' && e.message.includes('duplicate key'));
}

/** Public insert; no AuthContext (see the file comment). Returns the new row's id only. Throws `slot_taken`. */
export async function insertPublicDemoRequest(input: {
  name: string;
  email: string;
  company: string | null;
  phone: string | null;
  message: string | null;
  slotStart?: string | null;
}): Promise<{ id: string }> {
  try {
    const [row] = await db
      .insert(demoRequests)
      .values({
        name: input.name,
        email: input.email,
        company: input.company,
        phone: input.phone,
        message: input.message,
        slotStart: input.slotStart ? new Date(input.slotStart) : null,
      })
      .returning({ id: demoRequests.id });
    if (!row) throw new Error('insert_failed');
    return row;
  } catch (err) {
    if (isUniqueViolation(err)) throw new Error('slot_taken', { cause: err });
    throw err;
  }
}

/** Public read (see the file comment): booked slot starts from `from` on, as ISO strings. Nothing else. */
/** The firm's holiday dates ("YYYY-MM-DD"), dates only; no AuthContext (see the file comment). */
export async function systemDemoHolidayDates(): Promise<string[]> {
  const [row] = await db
    .select({ holidays: firmSettings.holidays })
    .from(firmSettings)
    .where(eq(firmSettings.id, 'firm'))
    .limit(1);
  const list = Array.isArray(row?.holidays) ? row.holidays : [];
  return list.flatMap((h) => (h && typeof h.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(h.date) ? [h.date] : []));
}

export async function systemBookedDemoSlots(from: Date): Promise<string[]> {
  const rows = await db
    .select({ slotStart: demoRequests.slotStart })
    .from(demoRequests)
    .where(and(isNotNull(demoRequests.slotStart), gte(demoRequests.slotStart, from)));
  return rows.flatMap((r) => (r.slotStart ? [r.slotStart.toISOString()] : []));
}

/** Link read (see the file comment): the request a verified booking link names. */
export async function systemDemoRequestForLink(id: string): Promise<DemoRequest | null> {
  const [row] = await db.select().from(demoRequests).where(eq(demoRequests.id, id)).limit(1);
  return row ? toDemoRequest(row) : null;
}

async function writeSlot(id: string, slotStart: string | null): Promise<DemoRequest | null> {
  try {
    const [row] = await db
      .update(demoRequests)
      .set({ slotStart: slotStart ? new Date(slotStart) : null })
      .where(eq(demoRequests.id, id))
      .returning();
    return row ? toDemoRequest(row) : null;
  } catch (err) {
    if (isUniqueViolation(err)) throw new Error('slot_taken', { cause: err });
    throw err;
  }
}

/** Link write (see the file comment): moves one request's slot. Throws `slot_taken`. */
export async function systemSetDemoSlot(id: string, slotStart: string | null): Promise<DemoRequest | null> {
  return writeSlot(id, slotStart);
}

/**
 * System read for the public route: the firm's support email from `firm_settings`, used as
 * the notice address when `DEMO_REQUEST_TO` is not set. Returns null when the row or the
 * address is missing. It reads one column and returns nothing else.
 */
export async function systemFirmSupportEmail(): Promise<string | null> {
  try {
    const [row] = await db
      .select({ supportEmail: firmSettings.supportEmail })
      .from(firmSettings)
      .where(eq(firmSettings.id, 'firm'))
      .limit(1);
    return row?.supportEmail?.trim() || null;
  } catch (err) {
    console.warn('[demo-request] firm settings read failed', err instanceof Error ? err.message : err);
    return null;
  }
}

export async function listDemoRequests(ctx: AuthContext, opts: { limit?: number } = {}): Promise<DemoRequest[]> {
  assertSuper(ctx);
  const rows = await db
    .select()
    .from(demoRequests)
    .orderBy(desc(demoRequests.createdAt))
    .limit(Math.min(Math.max(opts.limit ?? 100, 1), 500));
  return rows.map(toDemoRequest);
}

export async function getDemoRequest(ctx: AuthContext, id: string): Promise<DemoRequest | null> {
  assertSuper(ctx);
  const [row] = await db.select().from(demoRequests).where(eq(demoRequests.id, id)).limit(1);
  return row ? toDemoRequest(row) : null;
}

/** Marks a request as turned into a prospect. */
export async function markDemoRequestProspect(ctx: AuthContext, id: string, prospectId: string): Promise<void> {
  assertSuper(ctx, 'edit');
  await db.update(demoRequests).set({ prospectId }).where(eq(demoRequests.id, id));
}

/** Growth: change a request's slot, or clear it with null. Throws `slot_taken`. */
export async function setDemoRequestSlot(ctx: AuthContext, id: string, slotStart: string | null): Promise<DemoRequest | null> {
  assertSuper(ctx, 'edit');
  return writeSlot(id, slotStart);
}
