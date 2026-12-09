import 'server-only';

import { eq, sql } from 'drizzle-orm';
import type { AuthContext } from '@/auth/guards';
import { db } from '@/db/client';
import { profiles } from '@/db/schema';
import { isValidDbRole } from '@/lib/auth';

/**
 * THE ACTOR OF A BACKGROUND RUN — a job has no session, so it acts as the person who started it.
 * The profile is read again when the job runs, so a person who was disabled or changed role since
 * does not keep their old reach. Factored out of `askRunActor` (`ask-runs.ts`) so every job that
 * acts for a person (Ask runs, the onboarding tracker publish) builds the context the same way.
 *
 * System-level on purpose: the caller holds only the profile id it stored when the run started.
 */

/** The profile fields an actor context is built from. */
export interface ActorProfile {
  id: string;
  email: string | null;
  name: string | null;
  role: string;
  internId: string | null;
  clientId: string | null;
  status: string | null;
}

/**
 * The AuthContext the request guard would give this person, or null when it would refuse them: an
 * inactive profile, an unknown role, a developer or partner, or a project lead without an intern id.
 */
export function actorContextOf(person: ActorProfile): AuthContext | null {
  if (person.status !== 'active' || !isValidDbRole(person.role)) return null;
  if (person.role === 'developer' || person.role === 'partner') return null;
  if (person.role === 'intern' && !person.internId?.trim()) return null;
  return {
    userId: person.id,
    email: person.email ?? '',
    name: person.name?.trim() || person.email?.split('@')[0] || 'User',
    role: person.role,
    internId: person.internId ?? undefined,
    clientId: person.clientId ?? undefined,
  };
}

/** The profile columns `actorContextOf` reads, for a select that joins `profiles`. */
export const ACTOR_PROFILE_COLUMNS = {
  id: profiles.id,
  email: profiles.email,
  name: profiles.name,
  role: profiles.role,
  internId: profiles.internId,
  clientId: profiles.clientId,
  status: profiles.status,
} as const;

/** The AuthContext of the person with this profile id, read now, or null (see `actorContextOf`). */
export async function systemActorContext(profileId: string | null | undefined): Promise<AuthContext | null> {
  if (!profileId) return null;
  const [person] = await db.select(ACTOR_PROFILE_COLUMNS).from(profiles).where(eq(profiles.id, profileId)).limit(1);
  return person ? actorContextOf(person) : null;
}

/**
 * The AuthContext of the person with this login email (case ignored), or null. For operator
 * scripts that act as a named person, such as the onboarding loader (`scripts/onboarding-load.ts`).
 */
export async function systemActorContextByEmail(email: string): Promise<AuthContext | null> {
  const wanted = email.trim().toLowerCase();
  if (!wanted) return null;
  const [person] = await db
    .select(ACTOR_PROFILE_COLUMNS)
    .from(profiles)
    .where(eq(sql`lower(${profiles.email})`, wanted))
    .limit(1);
  return person ? actorContextOf(person) : null;
}
