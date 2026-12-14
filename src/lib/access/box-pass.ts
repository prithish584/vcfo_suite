import { levelCapFor, parseAccessKey } from '@/lib/access/catalog';
import { holdsBox, type AccessHolder } from '@/lib/access/effective';

/**
 * Zoho profiles (Z4): the modules whose role guards a box can open. Before Z4 an API route under one
 * of these modules refused every role below its legacy level (requireAdmin, requireAdminOrManager),
 * whatever boxes the person held. Now a person whose profile holds the request's box passes that
 * role guard, and the repository then checks the same box and scopes the data by role.
 *
 * Only modules whose repositories read the box (`holdsBox`) are here. A module joins this list in
 * the PR that converts its repository; until then it stays capped (catalog `LEVEL_CAPPED_MODULES`).
 * The super admin guard (`requireSuperAdmin`) never opens.
 */
export const BOX_PASS_MODULES: ReadonlySet<string> = new Set([
  'growth',
  'agent_results',
  'announcements',
  'knowledge_bank',
  'onboarding',
]);

/** API paths that keep their role guard even with the box: bulk import of projects stays firm-admin. */
export const BOX_PASS_EXCLUDED_PATHS: readonly string[] = ['/api/onboarding/bulk'];

function excluded(path: string): boolean {
  return BOX_PASS_EXCLUDED_PATHS.some((p) => path === p || path.startsWith(`${p}/`));
}

/**
 * True when this request's box lets the holder past a role guard that refused their role: the key
 * belongs to an open module, the path is not excluded, and the holder's profile has the box. A
 * client, a partner or a developer never passes (`holdsBox` is false outside the staff catalog).
 */
export function boxPasses(holder: AccessHolder | null | undefined, key: string | null, path: string | null): boolean {
  if (!holder || !key || !path) return false;
  const parsed = parseAccessKey(key);
  if (!parsed || !BOX_PASS_MODULES.has(parsed.module.id)) return false;
  if (levelCapFor(parsed.module, parsed.action) !== 'intern') return false;
  if (excluded(path)) return false;
  return holdsBox(holder, key);
}
