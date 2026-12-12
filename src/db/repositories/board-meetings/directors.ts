import 'server-only';
import { and, asc, eq } from 'drizzle-orm';
import { db } from '@/db/client';
import { companyDirectors, complianceEvents } from '@/db/schema';
import type { AuthContext } from '@/auth/guards';
import { checklistStateFromRow } from '@/db/repositories/engagements';
import type { EngagementDbRow } from '@/db/repositories/engagements';
import { recordAuditEvent } from '@/db/repositories/audit-events';
import { displayName, readProposedDirectors } from '@/lib/incorporation/proposed-directors';
import { addDaysIso, isIsoDate, todayIst } from '@/lib/board-meetings/dates';
import { UUID, conflict, incorporationOf, invalid, notFound, scopedEngagement } from './shared';
import { isDemoEmail } from '@/lib/demo-logins';
import type { CompanyDirector } from '@/lib/cin-lookup/types';

/**
 * COMPANY DIRECTORS — the director list of one client company over time. The director picker
 * of every notice reads the current ones (no `ceased_on`, or one after the meeting date).
 * After incorporation, the first read copies the proposed directors from the incorporation
 * checklist (`pre-15`), appointed on the incorporation date; before it the list is empty.
 * Adding a director or marking one as left records a DIR-12 event-based filing (30 days).
 * Staff in scope read and write; clients read their own company's current directors.
 */

export type DirectorRow = typeof companyDirectors.$inferSelect;

export interface DirectorDto {
  id: string;
  name: string;
  din: string | null;
  email: string | null;
  phone: string | null;
  designation: string;
  appointedOn: string | null;
  ceasedOn: string | null;
  ceaseReason: string | null;
  current: boolean;
}

export function toDirectorDto(r: DirectorRow, onDate: string = todayIst()): DirectorDto {
  return {
    id: r.id,
    name: r.name,
    din: r.din,
    email: r.email,
    phone: r.phone,
    designation: r.designation,
    appointedOn: r.appointedOn,
    ceasedOn: r.ceasedOn,
    ceaseReason: r.ceaseReason,
    current: !r.ceasedOn || r.ceasedOn > onDate,
  };
}

const nameKey = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * Seed the director list from the incorporation answers (Part B, `pre-15`), only once the
 * company is incorporated: the proposed directors become directors on the incorporation
 * date. Nothing is seeded before the Certificate of Incorporation.
 *
 * When rows were already seeded (including by the older code before COI, with no
 * appointment date), the next read fills what is still blank: the appointment date from the
 * incorporation date, and the DIN from the Part B entry of the same name. A value already
 * present is never overwritten, so repeated reads change nothing.
 */
export async function systemSeedDirectors(engagement: EngagementDbRow): Promise<void> {
  const inc = incorporationOf(engagement);
  if (!inc.incorporated) return;
  let proposed: ReturnType<typeof readProposedDirectors>;
  try {
    proposed = readProposedDirectors(checklistStateFromRow(engagement) as never);
  } catch {
    proposed = [];
  }
  const fromPartB = proposed
    .map((d) => {
      const name = displayName(d.values).trim();
      if (!name) return null;
      const email = (d.values.officialMailId || d.values.personalMailId || '').trim() || null;
      return {
        engagementId: engagement.id,
        name,
        din: (d.values.din ?? '').replace(/\s+/g, '').trim() || null,
        email,
        phone: (d.values.mobileNumber ?? '').trim() || null,
        designation: 'Director',
        appointedOn: inc.date,
        source: 'incorporation',
      };
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x));

  const existing = await db
    .select({ id: companyDirectors.id, name: companyDirectors.name, din: companyDirectors.din, appointedOn: companyDirectors.appointedOn, source: companyDirectors.source })
    .from(companyDirectors)
    .where(eq(companyDirectors.engagementId, engagement.id));
  if (existing.length === 0) {
    if (fromPartB.length) await db.insert(companyDirectors).values(fromPartB);
    return;
  }
  for (const row of existing) {
    if (row.source !== 'incorporation') continue;
    const match = fromPartB.find((p) => nameKey(p.name) === nameKey(row.name));
    const patch: { appointedOn?: string; din?: string } = {};
    if (!row.appointedOn && inc.date) patch.appointedOn = inc.date;
    if (!row.din && match?.din && DIN.test(match.din)) patch.din = match.din;
    if (Object.keys(patch).length === 0) continue;
    await db
      .update(companyDirectors)
      .set({ ...patch, updatedAt: new Date() })
      .where(and(eq(companyDirectors.id, row.id), eq(companyDirectors.engagementId, engagement.id)));
  }
}

/**
 * The current directors MCA lists for a company that already exists, written when its project is
 * created (owner decision, 11 Dec 2026). Like {@link systemSeedDirectors} it runs only on an empty
 * list and writes rows directly: these appointments are history, so no DIR-12 event is recorded.
 * The caller has just created the project, so there is no scope to check.
 */
export async function seedDirectorsFromMca(engagementId: string, directors: readonly CompanyDirector[], createdBy: string): Promise<number> {
  const rows = directors
    .filter((d) => d.name.trim())
    .map((d) => ({
      engagementId,
      name: d.name.trim(),
      din: d.din || null,
      designation: d.designation.trim() || 'Director',
      appointedOn: isIsoDate(d.appointmentDate) ? d.appointmentDate : null,
      source: 'mca',
      createdBy,
    }));
  if (rows.length === 0) return 0;
  const existing = await db.select({ id: companyDirectors.id }).from(companyDirectors).where(eq(companyDirectors.engagementId, engagementId)).limit(1);
  if (existing.length) return 0;
  await db.insert(companyDirectors).values(rows);
  return rows.length;
}

export async function listDirectors(ctx: AuthContext, engagementId: string, opts: { includePast?: boolean; onDate?: string } = {}): Promise<DirectorDto[]> {
  const engagement = await scopedEngagement(ctx, engagementId, true);
  // A company has no directors on record before its Certificate of Incorporation.
  if (!incorporationOf(engagement).incorporated) return [];
  await systemSeedDirectors(engagement);
  const rows = await db.select().from(companyDirectors).where(eq(companyDirectors.engagementId, engagement.id)).orderBy(asc(companyDirectors.createdAt), asc(companyDirectors.name));
  const all = rows.map((r) => toDirectorDto(r, opts.onDate));
  const visible = ctx.role === 'client' || !opts.includePast ? all.filter((d) => d.current) : all;
  // Clients see names and DINs only, never contact details.
  return ctx.role === 'client' ? visible.map((d) => ({ ...d, email: null, phone: null })) : visible;
}

export interface DirectorInput {
  name: string;
  din?: string | null;
  email?: string | null;
  phone?: string | null;
  designation?: string | null;
  appointedOn?: string | null;
}

function clean(v: string | null | undefined, max = 200): string | null {
  const t = (v ?? '').trim();
  return t ? t.slice(0, max) : null;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DIN = /^\d{8}$/;

function checkInput(input: DirectorInput): void {
  if (!clean(input.name)) throw invalid('name_required');
  const email = clean(input.email);
  if (email && !EMAIL.test(email)) throw invalid('bad_email');
  const din = clean(input.din);
  if (din && !DIN.test(din)) throw invalid('bad_din');
  if (input.appointedOn && !isIsoDate(input.appointedOn)) throw invalid('bad_date');
}

/**
 * A demo login (src/lib/demo-logins.ts) may only give a director a demo mailbox: board notices
 * and reminders go out from jobs that run outside the demo request, so a real address typed on
 * a demo company would be mailed.
 */
function checkDemoEmail(ctx: AuthContext, email: string | null | undefined): void {
  const e = clean(email);
  if (ctx.demo && e && !isDemoEmail(e)) throw invalid('demo_email_only');
}

/** DIR-12 within 30 days of an appointment or a cessation (event-based ROC filing). */
async function recordDir12(engagementId: string, eventDate: string, particular: string): Promise<void> {
  try {
    await db.insert(complianceEvents).values({
      engagementId,
      eventType: 'director_appointment',
      eventDate,
      dueDate: addDaysIso(eventDate, 30),
      particular: particular.slice(0, 300),
    });
  } catch (err) {
    console.error('[board-meetings] could not record the DIR-12 event', err);
  }
}

export async function addDirector(ctx: AuthContext, engagementId: string, input: DirectorInput): Promise<DirectorDto> {
  if (ctx.role === 'client') throw notFound();
  const engagement = await scopedEngagement(ctx, engagementId);
  checkInput(input);
  checkDemoEmail(ctx, input.email);
  // Adding a director records a DIR-12 filing, which a company only has after incorporation.
  if (!incorporationOf(engagement).incorporated) throw conflict('not_incorporated');
  await systemSeedDirectors(engagement);
  const appointedOn = input.appointedOn || todayIst();
  const [row] = await db
    .insert(companyDirectors)
    .values({
      engagementId: engagement.id,
      name: clean(input.name)!,
      din: clean(input.din),
      email: clean(input.email),
      phone: clean(input.phone, 40),
      designation: clean(input.designation, 80) ?? 'Director',
      appointedOn,
      source: 'manual',
      createdBy: ctx.userId,
    })
    .returning();
  await recordDir12(engagement.id, appointedOn, `DIR-12 · appointment of ${row!.name}`);
  await recordAuditEvent(ctx, { engagementId: engagement.id, action: 'director.added', summary: `Added director ${row!.name}`, metadata: { din: row!.din } });
  return toDirectorDto(row!);
}

async function scopedDirector(ctx: AuthContext, directorId: string): Promise<DirectorRow> {
  if (ctx.role === 'client' || !UUID.test(directorId)) throw notFound();
  const [row] = await db.select().from(companyDirectors).where(eq(companyDirectors.id, directorId)).limit(1);
  if (!row) throw notFound();
  await scopedEngagement(ctx, row.engagementId);
  return row;
}

export async function updateDirector(ctx: AuthContext, directorId: string, input: Partial<DirectorInput>): Promise<DirectorDto> {
  const row = await scopedDirector(ctx, directorId);
  checkInput({ name: input.name ?? row.name, din: input.din ?? row.din, email: input.email ?? row.email, appointedOn: input.appointedOn ?? null });
  if (input.email !== undefined) checkDemoEmail(ctx, input.email);
  const [next] = await db
    .update(companyDirectors)
    .set({
      name: input.name !== undefined ? clean(input.name)! : row.name,
      din: input.din !== undefined ? clean(input.din) : row.din,
      email: input.email !== undefined ? clean(input.email) : row.email,
      phone: input.phone !== undefined ? clean(input.phone, 40) : row.phone,
      designation: input.designation !== undefined ? clean(input.designation, 80) ?? 'Director' : row.designation,
      appointedOn: input.appointedOn !== undefined ? input.appointedOn || null : row.appointedOn,
      updatedAt: new Date(),
    })
    .where(eq(companyDirectors.id, row.id))
    .returning();
  return toDirectorDto(next!);
}

/** Mark a director as left: leaves every notice dated after `ceasedOn`; history is kept. */
export async function ceaseDirector(ctx: AuthContext, directorId: string, input: { ceasedOn: string; reason: string }): Promise<DirectorDto> {
  const row = await scopedDirector(ctx, directorId);
  if (!isIsoDate(input.ceasedOn)) throw invalid('bad_date');
  const reason = ['resigned', 'removed', 'disqualified', 'other'].includes(input.reason) ? input.reason : 'other';
  const [next] = await db
    .update(companyDirectors)
    .set({ ceasedOn: input.ceasedOn, ceaseReason: reason, updatedAt: new Date() })
    .where(and(eq(companyDirectors.id, row.id), eq(companyDirectors.engagementId, row.engagementId)))
    .returning();
  await recordDir12(row.engagementId, input.ceasedOn, `DIR-12 · cessation of ${row.name} (${reason})`);
  await recordAuditEvent(ctx, { engagementId: row.engagementId, action: 'director.ceased', summary: `Marked director ${row.name} as left (${reason})`, metadata: { reason, ceasedOn: input.ceasedOn } });
  return toDirectorDto(next!);
}

/** Rows by id for a meeting (any engagement already checked by the caller). */
export async function directorsOfEngagement(engagementDbId: string): Promise<DirectorRow[]> {
  return db.select().from(companyDirectors).where(eq(companyDirectors.engagementId, engagementDbId)).orderBy(asc(companyDirectors.createdAt));
}
