import 'server-only';
import { asc, eq, sql } from 'drizzle-orm';
import { db } from '@/db/client';
import { misTeamMembers, profiles } from '@/db/schema';
import type { AuthContext } from '@/auth/guards';
import { isFirmWideAdmin } from '@/lib/auth';
import { isMisStaffRole } from '@/lib/mis/roles';
import { assertMisRole, forbidden, invalid, UUID } from './shared';

/**
 * MIS — the MIS team (owner, 30 Nov 2026): staff who manage every book, whatever their app role.
 * Firm-wide admins add and remove members on the MIS page; `npm run mis:team` does the same from a
 * shell. A member must hold a staff role (super admin, admin, manager or project lead).
 */

export type TeamMember = { userId: string; name: string | null; email: string; role: string; createdAt: Date };

function assertAdmin(ctx: AuthContext): void {
  assertMisRole(ctx);
  if (!isFirmWideAdmin(ctx.role)) throw forbidden('admin_only');
}

async function members(): Promise<TeamMember[]> {
  return db
    .select({ userId: misTeamMembers.userId, name: profiles.name, email: profiles.email, role: profiles.role, createdAt: misTeamMembers.createdAt })
    .from(misTeamMembers)
    .innerJoin(profiles, eq(profiles.id, misTeamMembers.userId))
    .orderBy(asc(profiles.email));
}

export async function listMisTeam(ctx: AuthContext): Promise<TeamMember[]> {
  assertAdmin(ctx);
  return members();
}

async function addByEmail(email: string, addedBy: string | null): Promise<TeamMember> {
  const clean = (email ?? '').trim().toLowerCase();
  if (!clean.includes('@')) throw invalid('bad_email');
  const [person] = await db
    .select({ id: profiles.id, name: profiles.name, email: profiles.email, role: profiles.role })
    .from(profiles)
    .where(eq(sql`lower(${profiles.email})`, clean))
    .limit(1);
  if (!person) throw invalid('no_account');
  if (!isMisStaffRole(person.role)) throw invalid('not_staff');
  const [row] = await db.insert(misTeamMembers).values({ userId: person.id, addedBy }).onConflictDoNothing().returning({ createdAt: misTeamMembers.createdAt });
  return { userId: person.id, name: person.name, email: person.email, role: person.role, createdAt: row?.createdAt ?? new Date() };
}

export async function addMisTeamMember(ctx: AuthContext, email: string): Promise<TeamMember> {
  assertAdmin(ctx);
  return addByEmail(email, ctx.userId);
}

export async function removeMisTeamMember(ctx: AuthContext, userId: string): Promise<void> {
  assertAdmin(ctx);
  if (!UUID.test(userId ?? '')) throw invalid('bad_id');
  await db.delete(misTeamMembers).where(eq(misTeamMembers.userId, userId));
}

/** Script only (`npm run mis:team`), no session: the person running it is trusted. */
export async function systemAddMisTeamByEmail(email: string): Promise<TeamMember> {
  return addByEmail(email, null);
}

export async function systemRemoveMisTeamByEmail(email: string): Promise<boolean> {
  const [person] = await db.select({ id: profiles.id }).from(profiles).where(eq(sql`lower(${profiles.email})`, (email ?? '').trim().toLowerCase())).limit(1);
  if (!person) return false;
  const gone = await db.delete(misTeamMembers).where(eq(misTeamMembers.userId, person.id)).returning({ userId: misTeamMembers.userId });
  return gone.length > 0;
}

export async function systemListMisTeam(): Promise<TeamMember[]> {
  return members();
}
