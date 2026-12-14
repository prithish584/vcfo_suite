import {
  ACCESS_MODULES,
  ALL_ACCESS_KEYS,
  accessKey,
  defaultKeysFor,
  isAccessLevel,
  levelAllows,
  levelCapFor,
  parseAccessKey,
  type AccessAction,
  type AccessLevel,
} from './catalog';

/**
 * What a person may open, worked out from their level, their access role and their own extra or
 * removed boxes (docs/specs/access-control/PLAN.md, "How a person's access is built"):
 *
 *   keys = (access role keys, or the level's defaults) + added - removed
 *
 * then every key the level cannot hold is dropped (only Profiles and roles and People keep a level
 * since Z4, `levelCapFor`), and every edit, approve, delete or export key
 * brings its module's view key with it. Pure, so the guard, the API and the admin screens agree.
 */

export interface AccessInput {
  /** The person's database role. Only `admin`, `manager` and `intern` use the catalog. */
  role: string;
  /** The access role's keys; null when the person has none (the level's defaults apply). */
  roleKeys: readonly string[] | null;
  added?: readonly string[] | null;
  removed?: readonly string[] | null;
}

/** The level a database role sits at, or null for a role outside the catalog. */
export function accessLevelOf(role: string): AccessLevel | null {
  return isAccessLevel(role) ? role : null;
}

/** Keep only keys the level may hold, add implied view keys, and return them in catalog order. */
export function normaliseKeys(keys: Iterable<string>, level: AccessLevel): string[] {
  const set = new Set<string>();
  for (const key of keys) {
    const parsed = parseAccessKey(key);
    if (!parsed) continue;
    const min = levelCapFor(parsed.module, parsed.action);
    if (!min || !levelAllows(level, min)) continue;
    set.add(key);
    const view = levelCapFor(parsed.module, 'view');
    if (parsed.action !== 'view' && view && levelAllows(level, view)) set.add(accessKey(parsed.module.id, 'view'));
  }
  return ALL_ACCESS_KEYS.filter((k) => set.has(k));
}

/**
 * The person's keys, or null when the catalog does not apply (clients, partners, developers).
 * The super admin gets every key.
 */
export function effectiveAccess(input: AccessInput): string[] | null {
  if (input.role === 'super_admin') return [...ALL_ACCESS_KEYS];
  const level = accessLevelOf(input.role);
  if (!level) return null;
  const base = input.roleKeys ?? defaultKeysFor(level);
  const removed = new Set(input.removed ?? []);
  const all = [...base, ...(input.added ?? [])].filter((k) => !removed.has(k));
  return normaliseKeys(all, level);
}

/** Anything that carries a role and maybe its keys: an AuthContext or the client's access body. */
export interface AccessHolder {
  role: string;
  access?: readonly string[] | null;
}

/**
 * True when the holder may use `key`. The super admin may use everything. A role outside the
 * catalog is not limited here (its own guards apply). A staff holder with no keys loaded is
 * refused, so a missing lookup never opens a module.
 */
export function can(holder: AccessHolder | null | undefined, key: string): boolean {
  if (!holder) return false;
  if (holder.role === 'super_admin') return true;
  if (!accessLevelOf(holder.role)) return true;
  return Array.isArray(holder.access) ? holder.access.includes(key) : false;
}

/** True when the holder may at least view the module. */
export function canOpen(holder: AccessHolder | null | undefined, moduleId: string): boolean {
  return can(holder, accessKey(moduleId, 'view')) || canAnyAction(holder, moduleId);
}

function canAnyAction(holder: AccessHolder | null | undefined, moduleId: string): boolean {
  const mod = ACCESS_MODULES.find((m) => m.id === moduleId);
  if (!mod) return true;
  return (Object.keys(mod.actions) as AccessAction[]).some((a) => can(holder, accessKey(moduleId, a)));
}

/**
 * The difference between what a person has and their access role, as the two lists stored on the
 * profile. Used when an admin ticks boxes for one person.
 */
export function overridesFor(wanted: readonly string[], roleKeys: readonly string[], level: AccessLevel): { added: string[]; removed: string[] } {
  const want = new Set(normaliseKeys(wanted, level));
  const base = new Set(normaliseKeys(roleKeys, level));
  return {
    added: ALL_ACCESS_KEYS.filter((k) => want.has(k) && !base.has(k)),
    removed: ALL_ACCESS_KEYS.filter((k) => base.has(k) && !want.has(k)),
  };
}

/**
 * One box ticked or unticked in the admin grid. Ticking an edit-type box also ticks View; unticking
 * View clears the whole row, because the other boxes do nothing without it. Ticking a module that
 * `needs` another (Profitability needs MIS view) ticks that one too.
 */
export function toggleAccessKey(keys: readonly string[], key: string, on: boolean): string[] {
  const parsed = parseAccessKey(key);
  if (!parsed) return [...keys];
  const { module: mod, action } = parsed;
  const set = new Set(keys);
  if (on) {
    set.add(key);
    if (action !== 'view' && mod.actions.view) set.add(accessKey(mod.id, 'view'));
    if (mod.needs) set.add(mod.needs);
  } else if (action === 'view') {
    for (const a of Object.keys(mod.actions) as AccessAction[]) set.delete(accessKey(mod.id, a));
    for (const other of ACCESS_MODULES) if (other.needs === key) for (const a of Object.keys(other.actions) as AccessAction[]) set.delete(accessKey(other.id, a));
  } else {
    set.delete(key);
  }
  return ALL_ACCESS_KEYS.filter((k) => set.has(k));
}

/**
 * Zoho profiles (Z4): true when the holder's profile has the box. The super admin always; a role
 * outside the catalog (client, partner, developer) never. When a staff person's keys are not loaded
 * (a script, an old test context), the default profile of their level decides. Repositories
 * call it before their first query, so the box decides and the role then scopes the data.
 */
export function holdsBox(holder: AccessHolder | null | undefined, key: string): boolean {
  if (!holder) return false;
  if (holder.role === 'super_admin') return true;
  const level = accessLevelOf(holder.role);
  if (!level) return false;
  if (Array.isArray(holder.access)) return holder.access.includes(key);
  return defaultKeysFor(level).includes(key);
}
