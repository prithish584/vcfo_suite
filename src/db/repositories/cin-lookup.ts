import 'server-only';

import { eq, sql } from 'drizzle-orm';
import { db } from '@/db/client';
import { cinLookupCache } from '@/db/schema';
import type { AuthContext } from '@/auth/guards';
import type { NormalizedCompanyData } from '@/lib/cin-lookup/types';

/** How long the CIN lookup serves a record before it asks FalconeBiz again. */
const CIN_CACHE_TTL_HOURS = 24;

/**
 * MCA company master data is public, so the cache is not tenant-scoped: any staff member who may
 * use the lookup may read any cached CIN. The context is still taken so the seam's signature holds
 * and so each fetch is attributed to a person.
 *
 * `maxAgeHours` defaults to the lookup's 24 hours. Creating a project passes its own bound, so a
 * form left open a while still saves the record it showed, without asking FalconeBiz again.
 */
export async function getCachedCinLookup(
  _ctx: AuthContext,
  cin: string,
  opts: { maxAgeHours?: number } = {},
): Promise<{ data: NormalizedCompanyData; fetchedAt: Date } | null> {
  const maxAgeHours = opts.maxAgeHours ?? CIN_CACHE_TTL_HOURS;
  const [row] = await db
    .select({ data: cinLookupCache.data, fetchedAt: cinLookupCache.fetchedAt })
    .from(cinLookupCache)
    .where(eq(cinLookupCache.cin, cin.trim().toUpperCase()))
    .limit(1);
  if (!row) return null;
  if (Date.now() - row.fetchedAt.getTime() > maxAgeHours * 60 * 60 * 1000) return null;
  return { data: row.data as NormalizedCompanyData, fetchedAt: row.fetchedAt };
}

export async function saveCinLookup(ctx: AuthContext, cin: string, data: NormalizedCompanyData): Promise<void> {
  await db
    .insert(cinLookupCache)
    .values({ cin: cin.trim().toUpperCase(), data, source: 'falcon', fetchedAt: new Date(), fetchedBy: ctx.userId })
    .onConflictDoUpdate({
      target: cinLookupCache.cin,
      set: {
        data: sql`excluded.data`,
        source: sql`excluded.source`,
        fetchedAt: sql`excluded.fetched_at`,
        fetchedBy: sql`excluded.fetched_by`,
      },
    });
}
