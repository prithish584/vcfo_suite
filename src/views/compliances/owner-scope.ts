import type { Engagement } from '@/data/engagements';

/**
 * MINE / TEAM / ALL — the manager's and admin's switch on the compliance lists (Registrations,
 * Filings, Obligations, the compliance calendar). A project lead has no switch: the
 * repositories already give a lead only the items that are theirs (`leadOwns`), so every row
 * is theirs.
 *
 *   Mine — the clients I manage (`manager_id`, or the legacy `admin_id` with no manager);
 *   Team — those clients and every other client one of their leads works on;
 *   All  — everything my role may read.
 *
 * The switch narrows the roster in hand; it is a view choice, not an access rule. It shows
 * only when the person manages a client of their own, and the choice is remembered on the
 * device for every page that carries it.
 */

export type OwnerScope = 'mine' | 'team' | 'all';
export const OWNER_SCOPES: readonly OwnerScope[] = ['mine', 'team', 'all'];
export const OWNER_SCOPE_LABEL: Record<OwnerScope, string> = { mine: 'Mine', team: 'Team', all: 'All' };
export const OWNER_SCOPE_KEY = 'vcfo:remember:owner-scope';

export function isOwnerScope(value: unknown): value is OwnerScope {
  return typeof value === 'string' && (OWNER_SCOPES as readonly string[]).includes(value);
}

/** Roles that get the switch. */
export function hasOwnerScope(role: string | null | undefined): boolean {
  return role === 'manager' || role === 'admin' || role === 'super_admin';
}

function managedBy(e: Pick<Engagement, 'managerId' | 'adminId'>, userId: string): boolean {
  return e.managerId ? e.managerId === userId : e.adminId === userId;
}

function leadsOf(e: Pick<Engagement, 'internId' | 'leadIds'>): string[] {
  return [e.internId, ...(e.leadIds ?? [])].filter(Boolean);
}

/** The engagement ids in Mine and in Team for this person. */
export function ownerScopeSets(
  engagements: readonly Pick<Engagement, 'id' | 'managerId' | 'adminId' | 'internId' | 'leadIds'>[],
  userId: string | null | undefined,
): { mine: ReadonlySet<string>; team: ReadonlySet<string> } {
  if (!userId) return { mine: new Set(), team: new Set() };
  const mineList = engagements.filter((e) => managedBy(e, userId));
  const mine = new Set(mineList.map((e) => e.id));
  const myLeads = new Set(mineList.flatMap(leadsOf));
  const team = new Set(engagements.filter((e) => mine.has(e.id) || leadsOf(e).some((l) => myLeads.has(l))).map((e) => e.id));
  return { mine, team };
}

/** The roster narrowed to the scope picked; `all` leaves it whole. */
export function engagementsInOwnerScope<E extends Pick<Engagement, 'id'>>(
  engagements: readonly E[],
  scope: OwnerScope,
  sets: { mine: ReadonlySet<string>; team: ReadonlySet<string> },
): E[] {
  if (scope === 'all') return [...engagements];
  const keep = scope === 'mine' ? sets.mine : sets.team;
  return engagements.filter((e) => keep.has(e.id));
}

/** The choice remembered on this device, or Team (the default) when none is stored. */
export function readOwnerScope(): OwnerScope {
  try {
    const v = window.localStorage.getItem(OWNER_SCOPE_KEY);
    return isOwnerScope(v) ? v : 'team';
  } catch {
    return 'team';
  }
}

export function writeOwnerScope(scope: OwnerScope): void {
  try {
    window.localStorage.setItem(OWNER_SCOPE_KEY, scope);
  } catch {
    // Private mode: the choice is just not remembered.
  }
}
