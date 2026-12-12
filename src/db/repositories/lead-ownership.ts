import 'server-only';
import { inArray } from 'drizzle-orm';
import { db } from '@/db/client';
import { engagementLeads, engagements, profiles } from '@/db/schema';
import type { AuthContext } from '@/auth/guards';
import { leadOwns } from '@/lib/intern/intern-work';

/**
 * LEAD OWNERSHIP — the server side of `leadOwns`.
 *
 * Engagement scope (`listScopedEngagementIds`) gives a project lead every engagement they are
 * on, but one engagement can have several leads and its work is owned item by item. A
 * repository that lists items for a lead passes its rows through `keepLeadOwned`, so the lead
 * gets only the items assigned to them plus the ones every lead on the engagement shares.
 * Other roles get their rows back untouched (their scope is the engagement).
 *
 * Owners are profile ids (`tasks.assigned_to`, `compliance_instances.owner_id`,
 * `compliance_tasks.owner_id`); the rule works in intern ids, so the owners' intern ids and the
 * engagements' leads are read here in three small queries.
 */
export interface LeadOwnedKey {
  /** The engagement's database id. */
  engagementDbId: string | null;
  /** The owner's profile id, or null when the item is unassigned. */
  ownerProfileId: string | null | undefined;
}

export async function keepLeadOwned<T>(ctx: AuthContext, rows: T[], keyOf: (row: T) => LeadOwnedKey): Promise<T[]> {
  // Ask VCFO's read tools (`ctx.chat`) read firm-wide on purpose; leave them be.
  if (ctx.role !== 'intern' || ctx.chat || rows.length === 0) return rows;
  const me = { internId: ctx.internId ?? null, userId: ctx.userId };
  if (!me.internId) return [];

  const keys = rows.map(keyOf);
  const engIds = [...new Set(keys.map((k) => k.engagementDbId).filter((id): id is string => Boolean(id)))];
  if (engIds.length === 0) return [];
  const ownerIds = [...new Set(keys.map((k) => k.ownerProfileId).filter((id): id is string => Boolean(id)))];

  const [engRows, leadRows, ownerRows] = await Promise.all([
    db.select({ id: engagements.id, internId: engagements.internId }).from(engagements).where(inArray(engagements.id, engIds)),
    db
      .select({ engagementId: engagementLeads.engagementId, internId: engagementLeads.internId })
      .from(engagementLeads)
      .where(inArray(engagementLeads.engagementId, engIds)),
    ownerIds.length
      ? db.select({ id: profiles.id, internId: profiles.internId }).from(profiles).where(inArray(profiles.id, ownerIds))
      : Promise.resolve([] as Array<{ id: string; internId: string | null }>),
  ]);

  const leadsOf = new Map<string, { internId: string; leadIds: string[] }>();
  for (const e of engRows) leadsOf.set(e.id, { internId: e.internId ?? '', leadIds: [] });
  for (const l of leadRows) leadsOf.get(l.engagementId)?.leadIds.push(l.internId);
  const ownerIntern = new Map(ownerRows.map((p) => [p.id, p.internId ?? null]));

  return rows.filter((_, i) => {
    const key = keys[i]!;
    const engagement = key.engagementDbId ? leadsOf.get(key.engagementDbId) : undefined;
    if (!engagement) return false;
    const ownerId = key.ownerProfileId ?? null;
    return leadOwns(engagement, ownerId ? { userId: ownerId, internId: ownerIntern.get(ownerId) ?? null } : null, me);
  });
}
