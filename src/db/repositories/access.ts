import 'server-only';
import { asc, eq, inArray, sql } from 'drizzle-orm';
import { db } from '@/db/client';
import { accessRoles, profiles } from '@/db/schema';
import type { AuthContext } from '@/auth/guards';
import { isFirmWideAdmin } from '@/lib/auth';
import { recordAuditEvent } from '@/db/repositories/audit-events';
import { assertNotDemo } from '@/lib/demo-logins';
import { ACCESS_LEVELS, SYSTEM_ROLE_NAME, defaultKeysFor, isAccessLevel, type AccessLevel } from '@/lib/access/catalog';
import { CLIENT_ROLE_KEY, CLIENT_ROLE_NAME, normalisePortalKeys } from '@/lib/access/client-portal';
import { accessLevelOf, effectiveAccess, normaliseKeys, overridesFor } from '@/lib/access/effective';
import { isOwner } from '@/lib/access/owner';

/**
 * Access roles and each person's own boxes (docs/specs/access-control/PLAN.md).
 *
 * Who may write: a firm admin or the super admin. The API gate also asks for `access.edit`.
 * Three rules keep access safe:
 *  1. An editor can only give keys they hold themselves (the super admin holds all).
 *  2. Nobody changes their own access, and nobody changes the super admin's.
 *  3. The three system roles cannot be renamed or deleted, and a role in use cannot be deleted.
 *  4. Owner powers (src/lib/access/owner.ts): only the super admin changes the Admin role, an
 *     admin's own boxes, or who is a super admin. There is always at least one super admin.
 * Every change writes an audit event.
 */

export class AccessError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 403 | 404 | 409 = 400,
  ) {
    super(message);
  }
}

export interface AccessRoleRow {
  id: string;
  name: string;
  description: string | null;
  systemKey: AccessLevel | null;
  keys: string[];
  people: number;
  updatedAt: string;
}

export interface PersonAccess {
  userId: string;
  name: string;
  email: string;
  level: AccessLevel;
  accessRoleId: string;
  roleName: string;
  roleKeys: string[];
  added: string[];
  removed: string[];
  keys: string[];
}

function assertAccessEditor(ctx: AuthContext): void {
  assertNotDemo(ctx);
  if (!isFirmWideAdmin(ctx.role)) throw new AccessError('Only firm admins manage access', 403);
}

/** Keys the editor wants to give that they do not hold themselves. */
function keysBeyondEditor(ctx: AuthContext, keys: readonly string[]): string[] {
  if (ctx.role === 'super_admin') return [];
  const mine = new Set(ctx.access ?? []);
  return keys.filter((k) => !mine.has(k));
}

/** Create the three system roles from the catalog defaults when they are missing. Idempotent. */
async function ensureSystemRoles(): Promise<void> {
  const rows = await db.select({ systemKey: accessRoles.systemKey }).from(accessRoles).where(inArray(accessRoles.systemKey, [...ACCESS_LEVELS]));
  const have = new Set(rows.map((r) => r.systemKey));
  const missing = ACCESS_LEVELS.filter((l) => !have.has(l));
  if (missing.length === 0) return;
  await db
    .insert(accessRoles)
    .values(missing.map((level) => ({ name: SYSTEM_ROLE_NAME[level], systemKey: level, keys: normaliseKeys(defaultKeysFor(level), 'admin') })))
    .onConflictDoNothing();
}

/**
 * The keys of a person's access role, for the guard. `accessRoleId` wins; without it the system
 * role of the level is read. Null means "use the catalog defaults" (no row yet).
 * system: called by the guard before an AuthContext exists.
 */
export async function systemAccessRoleKeys(accessRoleId: string | null, level: AccessLevel): Promise<string[] | null> {
  const [row] = accessRoleId
    ? await db.select({ keys: accessRoles.keys }).from(accessRoles).where(eq(accessRoles.id, accessRoleId)).limit(1)
    : await db.select({ keys: accessRoles.keys }).from(accessRoles).where(eq(accessRoles.systemKey, level)).limit(1);
  return row ? row.keys : null;
}

function toRoleRow(r: typeof accessRoles.$inferSelect, people: number): AccessRoleRow {
  return {
    id: r.id,
    name: r.name,
    description: r.description,
    systemKey: isAccessLevel(r.systemKey) ? r.systemKey : null,
    keys: normaliseKeys(r.keys, 'admin'),
    people,
    updatedAt: r.updatedAt.toISOString(),
  };
}

/** Every access role with how many active staff use it. System roles first. */
export async function listAccessRoles(ctx: AuthContext): Promise<AccessRoleRow[]> {
  assertAccessEditor(ctx);
  await ensureSystemRoles();
  const [roles, staff] = await Promise.all([
    db.select().from(accessRoles).orderBy(asc(accessRoles.createdAt)),
    db
      .select({ role: profiles.role, accessRoleId: profiles.accessRoleId })
      .from(profiles)
      .where(sql`${profiles.role} in ('admin', 'manager', 'intern') and ${profiles.status} = 'active'`),
  ]);
  const bySystem = new Map(roles.filter((r) => r.systemKey).map((r) => [r.systemKey as string, r.id]));
  const counts = new Map<string, number>();
  for (const p of staff) {
    const id = p.accessRoleId ?? bySystem.get(p.role);
    if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  // The Client role has its own panel (P6); it is never a staff role.
  const rows = roles.filter((r) => r.systemKey !== CLIENT_ROLE_KEY).map((r) => toRoleRow(r, counts.get(r.id) ?? 0));
  return [...rows.filter((r) => r.systemKey), ...rows.filter((r) => !r.systemKey)];
}

function cleanName(name: string): string {
  const n = name.trim().replace(/\s+/g, ' ');
  if (n.length < 2 || n.length > 60) throw new AccessError('Role name must be 2 to 60 characters');
  return n;
}

async function assertNameFree(name: string, exceptId?: string): Promise<void> {
  const [row] = await db
    .select({ id: accessRoles.id })
    .from(accessRoles)
    .where(sql`lower(${accessRoles.name}) = lower(${name})`)
    .limit(1);
  if (row && row.id !== exceptId) throw new AccessError('A role with this name already exists', 409);
}

export async function createAccessRole(
  ctx: AuthContext,
  input: { name: string; description?: string | null; keys: string[] },
): Promise<AccessRoleRow> {
  assertAccessEditor(ctx);
  const name = cleanName(input.name);
  if ([...Object.values(SYSTEM_ROLE_NAME), CLIENT_ROLE_NAME].some((n) => n.toLowerCase() === name.toLowerCase())) {
    throw new AccessError('That name belongs to a system role', 409);
  }
  await assertNameFree(name);
  const keys = normaliseKeys(input.keys, 'admin');
  const beyond = keysBeyondEditor(ctx, keys);
  if (beyond.length) throw new AccessError(`You cannot give access you do not have: ${beyond.join(', ')}`, 403);
  const [row] = await db
    .insert(accessRoles)
    .values({ name, description: input.description?.trim() || null, keys, createdBy: ctx.userId })
    .returning();
  await recordAuditEvent(ctx, { action: 'access.role.create', summary: `Created access role ${name}`, metadata: { roleId: row.id, keys } });
  return toRoleRow(row, 0);
}

export async function updateAccessRole(
  ctx: AuthContext,
  id: string,
  input: { name?: string; description?: string | null; keys?: string[] },
): Promise<AccessRoleRow> {
  assertAccessEditor(ctx);
  const [current] = await db.select().from(accessRoles).where(eq(accessRoles.id, id)).limit(1);
  if (!current) throw new AccessError('Role not found', 404);
  if (current.systemKey === CLIENT_ROLE_KEY) throw new AccessError('Change the Client role on its own panel');
  if (current.systemKey === 'admin' && !isOwner(ctx.role)) {
    throw new AccessError('Only the super admin can change the Admin role', 403);
  }
  const patch: Partial<typeof accessRoles.$inferInsert> = { updatedAt: new Date() };
  if (input.name !== undefined && input.name.trim() !== current.name) {
    if (current.systemKey) throw new AccessError('A system role cannot be renamed');
    const name = cleanName(input.name);
    await assertNameFree(name, id);
    patch.name = name;
  }
  if (input.description !== undefined) patch.description = input.description?.trim() || null;
  let addedKeys: string[] = [];
  let removedKeys: string[] = [];
  if (input.keys) {
    const keys = normaliseKeys(input.keys, 'admin');
    const before = new Set(normaliseKeys(current.keys, 'admin'));
    addedKeys = keys.filter((k) => !before.has(k));
    removedKeys = [...before].filter((k) => !keys.includes(k));
    const beyond = keysBeyondEditor(ctx, [...addedKeys, ...removedKeys]);
    if (beyond.length) throw new AccessError(`You cannot change access you do not have: ${beyond.join(', ')}`, 403);
    if (current.systemKey === ctx.role && current.systemKey && ctx.role !== 'super_admin' && removedKeys.some((k) => k.startsWith('access.'))) {
      throw new AccessError('You cannot remove access control from your own role', 403);
    }
    patch.keys = keys;
  }
  const [row] = await db.update(accessRoles).set(patch).where(eq(accessRoles.id, id)).returning();
  await recordAuditEvent(ctx, {
    action: 'access.role.update',
    summary: `Changed access role ${row.name}`,
    metadata: { roleId: id, added: addedKeys, removed: removedKeys },
  });
  const roles = await listAccessRoles(ctx);
  return roles.find((r) => r.id === id) ?? toRoleRow(row, 0);
}

export async function deleteAccessRole(ctx: AuthContext, id: string): Promise<void> {
  assertAccessEditor(ctx);
  const [current] = await db.select().from(accessRoles).where(eq(accessRoles.id, id)).limit(1);
  if (!current) throw new AccessError('Role not found', 404);
  if (current.systemKey) throw new AccessError('A system role cannot be deleted');
  const [used] = await db.select({ n: sql<number>`count(*)::int` }).from(profiles).where(eq(profiles.accessRoleId, id));
  if ((used?.n ?? 0) > 0) throw new AccessError(`${used.n} people use this role. Move them to another role first.`, 409);
  await db.delete(accessRoles).where(eq(accessRoles.id, id));
  await recordAuditEvent(ctx, { action: 'access.role.delete', summary: `Deleted access role ${current.name}`, metadata: { roleId: id } });
}

async function loadPerson(userId: string) {
  const [p] = await db
    .select({
      id: profiles.id,
      name: profiles.name,
      email: profiles.email,
      role: profiles.role,
      accessRoleId: profiles.accessRoleId,
      added: profiles.accessAdded,
      removed: profiles.accessRemoved,
    })
    .from(profiles)
    .where(eq(profiles.id, userId))
    .limit(1);
  return p ?? null;
}

async function roleFor(accessRoleId: string | null, level: AccessLevel) {
  await ensureSystemRoles();
  const [row] = accessRoleId
    ? await db.select().from(accessRoles).where(eq(accessRoles.id, accessRoleId)).limit(1)
    : await db.select().from(accessRoles).where(eq(accessRoles.systemKey, level)).limit(1);
  if (!row) throw new AccessError('Role not found', 404);
  if (row.systemKey === CLIENT_ROLE_KEY) throw new AccessError('The Client role is for clients only');
  return row;
}

export async function getPersonAccess(ctx: AuthContext, userId: string): Promise<PersonAccess> {
  assertAccessEditor(ctx);
  const p = await loadPerson(userId);
  const level = p ? accessLevelOf(p.role) : null;
  if (!p || !level) throw new AccessError('Person not found', 404);
  const role = await roleFor(p.accessRoleId, level);
  return {
    userId: p.id,
    name: p.name?.trim() || p.email,
    email: p.email,
    level,
    accessRoleId: role.id,
    roleName: role.name,
    roleKeys: normaliseKeys(role.keys, level),
    added: normaliseKeys(p.added, level),
    removed: p.removed.filter((k) => role.keys.includes(k)),
    keys: effectiveAccess({ role: level, roleKeys: role.keys, added: p.added, removed: p.removed }) ?? [],
  };
}

/**
 * Give a person an access role and, when `keys` is sent, exactly those boxes (stored as the
 * difference from the role). Without `keys` the person gets the role as it is.
 */
export async function setPersonAccess(
  ctx: AuthContext,
  userId: string,
  input: { accessRoleId: string; keys?: string[] },
): Promise<PersonAccess> {
  assertAccessEditor(ctx);
  if (userId === ctx.userId) throw new AccessError('You cannot change your own access', 403);
  const p = await loadPerson(userId);
  if (p?.role === 'super_admin') throw new AccessError('The super admin always has every module', 403);
  const level = p ? accessLevelOf(p.role) : null;
  if (!p || !level) throw new AccessError('Person not found', 404);
  if (level === 'admin' && !isOwner(ctx.role)) throw new AccessError("Only the super admin can change an admin's access", 403);
  const before = await getPersonAccess(ctx, userId);
  const role = await roleFor(input.accessRoleId, level);
  const roleKeys = normaliseKeys(role.keys, level);
  const wanted = input.keys ? normaliseKeys(input.keys, level) : roleKeys;
  const gained = wanted.filter((k) => !before.keys.includes(k));
  const lost = before.keys.filter((k) => !wanted.includes(k));
  const beyond = keysBeyondEditor(ctx, [...gained, ...lost]);
  if (beyond.length) throw new AccessError(`You cannot change access you do not have: ${beyond.join(', ')}`, 403);
  const { added, removed } = overridesFor(wanted, roleKeys, level);
  await db
    .update(profiles)
    .set({ accessRoleId: role.systemKey === level ? null : role.id, accessAdded: added, accessRemoved: removed, updatedAt: new Date() })
    .where(eq(profiles.id, userId));
  await recordAuditEvent(ctx, {
    action: 'access.person.update',
    summary: `Changed access for ${p.name?.trim() || p.email}: role ${role.name}`,
    metadata: { userId, roleId: role.id, gained, lost },
  });
  return getPersonAccess(ctx, userId);
}

export interface SuperAdminRow {
  userId: string;
  name: string;
  email: string;
}

/** The firm's super admins (owners), oldest first. Owner only. */
export async function listSuperAdmins(ctx: AuthContext): Promise<SuperAdminRow[]> {
  if (!isOwner(ctx.role)) throw new AccessError('Only the super admin can see this', 403);
  const rows = await db
    .select({ id: profiles.id, name: profiles.name, email: profiles.email })
    .from(profiles)
    .where(sql`${profiles.role} = 'super_admin' and ${profiles.status} = 'active'`)
    .orderBy(asc(profiles.createdAt));
  return rows.map((r) => ({ userId: r.id, name: r.name?.trim() || r.email, email: r.email }));
}

/**
 * Make an active firm admin a super admin (Zoho's "transfer ownership" is this, then step down).
 * Owner only. The new super admin has every key; their own boxes stay stored but are not read.
 */
export async function promoteToSuperAdmin(ctx: AuthContext, userId: string): Promise<SuperAdminRow> {
  assertNotDemo(ctx);
  if (!isOwner(ctx.role)) throw new AccessError('Only the super admin can make a super admin', 403);
  const [p] = await db
    .select({ id: profiles.id, name: profiles.name, email: profiles.email, role: profiles.role, status: profiles.status })
    .from(profiles)
    .where(eq(profiles.id, userId))
    .limit(1);
  if (!p) throw new AccessError('Person not found', 404);
  if (p.role !== 'admin' || p.status !== 'active') throw new AccessError('Only an active admin can become a super admin');
  await db.update(profiles).set({ role: 'super_admin', updatedAt: new Date() }).where(eq(profiles.id, userId));
  const name = p.name?.trim() || p.email;
  await recordAuditEvent(ctx, { action: 'owner.promote', summary: `Made ${name} a super admin`, metadata: { userId } });
  return { userId, name, email: p.email };
}

/**
 * The signed-in super admin becomes a firm admin. Refused when they are the last super admin, so
 * the firm always has an owner. Their access becomes the Admin role.
 */
export async function stepDownFromSuperAdmin(ctx: AuthContext): Promise<void> {
  assertNotDemo(ctx);
  if (!isOwner(ctx.role)) throw new AccessError('Only a super admin can step down', 403);
  const [others] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(profiles)
    .where(sql`${profiles.role} = 'super_admin' and ${profiles.status} = 'active' and ${profiles.id} <> ${ctx.userId}`);
  if ((others?.n ?? 0) < 1) throw new AccessError('Make another super admin first. The firm must always have one.', 409);
  await db
    .update(profiles)
    .set({ role: 'admin', accessRoleId: null, accessAdded: [], accessRemoved: [], updatedAt: new Date() })
    .where(eq(profiles.id, ctx.userId));
  await recordAuditEvent(ctx, { action: 'owner.step_down', summary: 'Stepped down from super admin to admin', metadata: { userId: ctx.userId } });
}

/**
 * The Client role's card keys (docs/specs/access-control/ONE-APP.md, P6). Null means no row yet,
 * which means every client Home card is on (day one).
 * system: read for any signed-in client or staff person; it only hides Home cards.
 */
export async function clientRoleKeys(): Promise<string[] | null> {
  const [row] = await db.select({ keys: accessRoles.keys }).from(accessRoles).where(eq(accessRoles.systemKey, CLIENT_ROLE_KEY)).limit(1);
  return row ? normalisePortalKeys(row.keys) : null;
}

/** Save the Client role's card keys. Firm admins and the super admin only. */
export async function setClientRoleKeys(ctx: AuthContext, keys: readonly string[]): Promise<string[]> {
  assertAccessEditor(ctx);
  const clean = normalisePortalKeys(keys);
  const [current] = await db.select().from(accessRoles).where(eq(accessRoles.systemKey, CLIENT_ROLE_KEY)).limit(1);
  if (current) {
    await db.update(accessRoles).set({ keys: clean, updatedAt: new Date() }).where(eq(accessRoles.id, current.id));
  } else {
    // A custom staff role may already be called "Client"; the row then takes a longer name.
    const [taken] = await db
      .select({ id: accessRoles.id })
      .from(accessRoles)
      .where(sql`lower(${accessRoles.name}) = lower(${CLIENT_ROLE_NAME})`)
      .limit(1);
    const name = taken ? `${CLIENT_ROLE_NAME} portal` : CLIENT_ROLE_NAME;
    await db.insert(accessRoles).values({ name, systemKey: CLIENT_ROLE_KEY, keys: clean, createdBy: ctx.userId }).onConflictDoNothing();
  }
  await recordAuditEvent(ctx, { action: 'access.client_role.update', summary: 'Changed the Client role', metadata: { keys: clean } });
  return clean;
}
