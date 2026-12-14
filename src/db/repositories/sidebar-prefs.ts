import 'server-only';

import { eq } from 'drizzle-orm';
import { db } from '@/db/client';
import { sidebarPrefs } from '@/db/schema';
import type { AuthContext } from '@/auth/guards';
import { cleanNavOrder, type NavOrderSurface } from '@/lib/shell/nav-order';

/**
 * SIDEBAR PREFS (owner request, 14 Dec 2026): each person's own sidebar order.
 *
 * >>> ACCESS CONTROL (Path A) <<<
 * Owner only: every read and write is keyed by `ctx.userId`; no caller-supplied profile id exists.
 * The order only arranges the rows the person can already see, so it opens nothing: access control
 * still decides which rows the sidebar draws. Any role may keep its own order.
 */

/** The person's saved order for one sidebar, or null for the app's default order. */
export async function getOwnSidebarOrder(ctx: AuthContext, surface: NavOrderSurface): Promise<string[] | null> {
  const [row] = await db
    .select({ navOrder: sidebarPrefs.navOrder })
    .from(sidebarPrefs)
    .where(eq(sidebarPrefs.profileId, ctx.userId))
    .limit(1);
  return cleanNavOrder(row?.navOrder?.[surface]);
}

/** Save (or, with null, reset) the person's order for one sidebar. The other sidebar keeps its order. */
export async function setOwnSidebarOrder(
  ctx: AuthContext,
  surface: NavOrderSurface,
  order: readonly string[] | null,
): Promise<string[] | null> {
  const clean = order ? cleanNavOrder(order) : null;
  const [row] = await db
    .select({ navOrder: sidebarPrefs.navOrder })
    .from(sidebarPrefs)
    .where(eq(sidebarPrefs.profileId, ctx.userId))
    .limit(1);
  const next: Record<string, string[]> = { ...(row?.navOrder ?? {}) };
  if (clean) next[surface] = clean;
  else delete next[surface];
  const now = new Date();
  await db
    .insert(sidebarPrefs)
    .values({ profileId: ctx.userId, navOrder: next, updatedAt: now })
    .onConflictDoUpdate({ target: sidebarPrefs.profileId, set: { navOrder: next, updatedAt: now } });
  return clean;
}
