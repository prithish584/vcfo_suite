import 'server-only';
import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { db } from '@/db/client';
import { accessChangeRequests, accessRoles, engagements, profiles } from '@/db/schema';
import type { AuthContext } from '@/auth/guards';
import { isFirmWideAdmin } from '@/lib/auth';
import { recordAuditEvent } from '@/db/repositories/audit-events';
import { assertNotDemo } from '@/lib/demo-logins';
import { ACCESS_LEVELS, SYSTEM_ROLE_NAME, defaultKeysFor, describeBoxChange, isAccessLevel, type AccessLevel } from '@/lib/access/catalog';
import { CLIENT_ROLE_KEY, CLIENT_ROLE_NAME, normalisePortalKeys } from '@/lib/access/client-portal';
import { accessLevelOf, effectiveAccess, normaliseKeys, overridesFor } from '@/lib/access/effective';
import { mayViewAs } from '@/lib/access/view-as-cookie';
import { createNotificationsForUsers } from '@/db/repositories/notifications';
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
  /** Roles plus: the clients (engagement ids) this person is limited to; null means every client. */
  clientIds: string[] | null;
  /** Roles plus: a change for this person that waits for the super admin, if any. */
  pending: AccessChangeRow | null;
}

/** The wanted state an access change carries (stored as `access_change_requests.payload`). */
export interface AccessChangePayload {
  accessRoleId: string;
  roleName: string;
  keys: string[];
  clientIds: string[] | null;
  gained: string[];
  lost: string[];
  clientsBefore: string[] | null;
}

export interface AccessChangeRow {
  id: string;
  targetUserId: string;
  targetName: string;
  requestedBy: string;
  requestedByName: string;
  kind: 'set' | 'clone';
  cloneFromName: string | null;
  status: 'pending' | 'approved' | 'rejected' | 'replaced';
  roleName: string;
  gained: string[];
  lost: string[];
  clientIds: string[] | null;
  clientsBefore: string[] | null;
  note: string | null;
  createdAt: string;
  decidedAt: string | null;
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

/**
 * Zoho profiles (Z5): the profile a staff person works under, with its name, so the guard can put
 * the profile on every audit row. Null when the row is missing (the level's defaults apply).
 */
export async function systemAccessRole(
  accessRoleId: string | null,
  level: AccessLevel,
): Promise<{ id: string; name: string; keys: string[] } | null> {
  const cols = { id: accessRoles.id, name: accessRoles.name, keys: accessRoles.keys };
  const [row] = accessRoleId
    ? await db.select(cols).from(accessRoles).where(eq(accessRoles.id, accessRoleId)).limit(1)
    : await db.select(cols).from(accessRoles).where(eq(accessRoles.systemKey, level)).limit(1);
  return row ?? null;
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
  if (n.length < 2 || n.length > 60) throw new AccessError('Profile name must be 2 to 60 characters');
  return n;
}

async function assertNameFree(name: string, exceptId?: string): Promise<void> {
  const [row] = await db
    .select({ id: accessRoles.id })
    .from(accessRoles)
    .where(sql`lower(${accessRoles.name}) = lower(${name})`)
    .limit(1);
  if (row && row.id !== exceptId) throw new AccessError('A profile with this name already exists', 409);
}

export async function createAccessRole(
  ctx: AuthContext,
  input: { name: string; description?: string | null; keys: string[] },
): Promise<AccessRoleRow> {
  assertAccessEditor(ctx);
  const name = cleanName(input.name);
  if ([...Object.values(SYSTEM_ROLE_NAME), CLIENT_ROLE_NAME].some((n) => n.toLowerCase() === name.toLowerCase())) {
    throw new AccessError('That name belongs to a default profile', 409);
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
    throw new AccessError('Only the super admin can change the Admin profile', 403);
  }
  const patch: Partial<typeof accessRoles.$inferInsert> = { updatedAt: new Date() };
  if (input.name !== undefined && input.name.trim() !== current.name) {
    if (current.systemKey) throw new AccessError('A default profile cannot be renamed');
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
    summary: withChange(`Changed access role ${row.name}`, describeBoxChange(addedKeys, removedKeys)),
    metadata: { roleId: id, added: addedKeys, removed: removedKeys },
  });
  const roles = await listAccessRoles(ctx);
  return roles.find((r) => r.id === id) ?? toRoleRow(row, 0);
}

/** An audit summary with the boxes that changed (Z5), when any did. */
function withChange(summary: string, change: string): string {
  return change ? `${summary} (${change})` : summary;
}

/** Where the people on a deleted profile go: another profile's id, or `default` for their role's own profile. */
export type ProfileMoveTarget = string | 'default';

/**
 * Delete a custom profile (Zoho: "delete a profile and move its users"). Nobody uses it: it is
 * deleted. People use it: `moveTo` must say where they go, and only the super admin may move them,
 * because a move changes people's access without the approval step. The move and the delete are one
 * transaction, and every moved person is in the audit entry. Their own extra and removed boxes stay.
 */
export async function deleteAccessRole(ctx: AuthContext, id: string, opts: { moveTo?: ProfileMoveTarget | null } = {}): Promise<{ moved: number }> {
  assertAccessEditor(ctx);
  const [current] = await db.select().from(accessRoles).where(eq(accessRoles.id, id)).limit(1);
  if (!current) throw new AccessError('Profile not found', 404);
  if (current.systemKey) throw new AccessError('A default profile cannot be deleted');
  const users = await db.select({ id: profiles.id }).from(profiles).where(eq(profiles.accessRoleId, id));
  const moveTo = opts.moveTo ?? null;
  if (users.length > 0) {
    if (!moveTo) throw new AccessError(`${users.length} people use this profile. Pick a profile to move them to.`, 409);
    if (!isOwner(ctx.role)) throw new AccessError('Only the super admin can move people to another profile', 403);
  }
  let target: { id: string | null; name: string } = { id: null, name: 'their role default' };
  if (users.length > 0 && moveTo !== 'default') {
    if (moveTo === id) throw new AccessError('Pick another profile to move them to');
    const [row] = await db.select().from(accessRoles).where(eq(accessRoles.id, moveTo as string)).limit(1);
    if (!row || row.systemKey === CLIENT_ROLE_KEY) throw new AccessError('Profile to move to not found', 404);
    // A default profile is "their role's default": the person keeps no id, as today.
    target = row.systemKey ? { id: null, name: row.name } : { id: row.id, name: row.name };
  }
  const movedIds = users.map((u) => u.id);
  await db.transaction(async (tx) => {
    if (movedIds.length) await tx.update(profiles).set({ accessRoleId: target.id }).where(inArray(profiles.id, movedIds));
    await tx.delete(accessRoles).where(eq(accessRoles.id, id));
  });
  await recordAuditEvent(ctx, {
    action: 'access.role.delete',
    summary: movedIds.length
      ? `Deleted profile ${current.name} and moved ${movedIds.length} people to ${target.name}`
      : `Deleted profile ${current.name}`,
    metadata: { roleId: id, movedTo: target.id, movedUserIds: movedIds },
  });
  return { moved: movedIds.length };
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
      clientIds: profiles.accessClientIds,
      status: profiles.status,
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
    clientIds: level === 'admin' ? null : (p.clientIds ?? null),
    pending: (await listAccessChanges(ctx, { targetUserId: p.id, status: 'pending' }))[0] ?? null,
  };
}

/** What an editor wants for one person: an access role, maybe exact boxes, maybe a client limit. */
export interface PersonAccessInput {
  accessRoleId: string;
  keys?: string[];
  /** Roles plus: engagement ids to limit to; null clears the limit; undefined keeps it as it is. */
  clientIds?: string[] | null;
}

/** The checked, final state for one person and what it changes. Throws when a rule refuses it. */
async function planPersonAccess(ctx: AuthContext, userId: string, input: PersonAccessInput) {
  if (userId === ctx.userId) throw new AccessError('You cannot change your own access', 403);
  const p = await loadPerson(userId);
  if (p?.role === 'super_admin') throw new AccessError('The super admin always has every module', 403);
  const level = p ? accessLevelOf(p.role) : null;
  if (!p || !level) throw new AccessError('Person not found', 404);
  if (level === 'admin' && !isOwner(ctx.role)) throw new AccessError("Only the super admin can change an admin's access", 403);
  const role = await roleFor(input.accessRoleId, level);
  const roleKeys = normaliseKeys(role.keys, level);
  const wanted = input.keys ? normaliseKeys(input.keys, level) : roleKeys;
  const current = effectiveAccess({ role: level, roleKeys: (await roleFor(p.accessRoleId, level)).keys, added: p.added, removed: p.removed }) ?? [];
  const gained = wanted.filter((k) => !current.includes(k));
  const lost = current.filter((k) => !wanted.includes(k));
  const beyond = keysBeyondEditor(ctx, [...gained, ...lost]);
  if (beyond.length) throw new AccessError(`You cannot change access you do not have: ${beyond.join(', ')}`, 403);
  const clientsBefore = level === 'admin' ? null : (p.clientIds ?? null);
  const clientIds = input.clientIds === undefined ? clientsBefore : await cleanClientIds(input.clientIds, level);
  return { p, level, role, roleKeys, wanted, gained, lost, clientIds, clientsBefore };
}

type AccessPlan = Awaited<ReturnType<typeof planPersonAccess>>;

/**
 * A client limit as stored: unique ids of live engagements, or null for no limit. A whole-firm
 * person (admin level) sees every client by definition, so a limit is refused for them.
 */
async function cleanClientIds(ids: string[] | null, level: AccessLevel): Promise<string[] | null> {
  if (ids === null) return null;
  if (level === 'admin') throw new AccessError('A whole-firm person sees every client. Pick Manager or Project lead to limit clients.');
  const unique = [...new Set(ids.map((id) => id.trim()).filter(Boolean))];
  if (unique.length === 0) return [];
  const rows = await db
    .select({ id: engagements.id })
    .from(engagements)
    .where(and(inArray(engagements.id, unique), isNull(engagements.deletedAt)));
  const live = new Set(rows.map((r) => r.id));
  return unique.filter((id) => live.has(id));
}

function sameClients(a: string[] | null, b: string[] | null): boolean {
  if (a === null || b === null) return a === b;
  return a.length === b.length && [...a].sort().join() === [...b].sort().join();
}

async function applyPlan(ctx: AuthContext, plan: AccessPlan, meta: Record<string, unknown> = {}): Promise<void> {
  const { p, level, role, roleKeys, wanted, gained, lost, clientIds, clientsBefore } = plan;
  const { added, removed } = overridesFor(wanted, roleKeys, level);
  await db
    .update(profiles)
    .set({
      accessRoleId: role.systemKey === level ? null : role.id,
      accessAdded: added,
      accessRemoved: removed,
      accessClientIds: clientIds,
      updatedAt: new Date(),
    })
    .where(eq(profiles.id, p.id));
  await recordAuditEvent(ctx, {
    action: 'access.person.update',
    summary: withChange(`Changed access for ${p.name?.trim() || p.email}: role ${role.name}`, describeBoxChange(gained, lost)),
    metadata: { userId: p.id, roleId: role.id, gained, lost, clientIds, clientsBefore, ...meta },
  });
}

/** The super admin decides access changes; every other editor's change waits for them. */
function appliesAtOnce(ctx: AuthContext): boolean {
  return ctx.role === 'super_admin';
}

/**
 * Give a person an access role and, when `keys` is sent, exactly those boxes (stored as the
 * difference from the role), and, when `clientIds` is sent, a client limit. The super admin's
 * change applies at once. A firm admin's change is checked the same way, then waits for the super
 * admin as a pending request (roles plus, owner Q4); the answer's `pending` names it.
 */
export async function setPersonAccess(
  ctx: AuthContext,
  userId: string,
  input: PersonAccessInput,
  opts: { cloneFrom?: { id: string; name: string } } = {},
): Promise<PersonAccess> {
  assertAccessEditor(ctx);
  const plan = await planPersonAccess(ctx, userId, input);
  const cloneMeta = opts.cloneFrom ? { clonedFrom: opts.cloneFrom.id } : {};
  if (appliesAtOnce(ctx)) {
    await applyPlan(ctx, plan, cloneMeta);
    return getPersonAccess(ctx, userId);
  }
  const nothing = plan.gained.length === 0 && plan.lost.length === 0 && sameClients(plan.clientIds, plan.clientsBefore) && (plan.p.accessRoleId ?? null) === (plan.role.systemKey === plan.level ? null : plan.role.id);
  if (nothing) return getPersonAccess(ctx, userId);
  await requestChange(ctx, plan, opts.cloneFrom);
  return getPersonAccess(ctx, userId);
}

async function requestChange(ctx: AuthContext, plan: AccessPlan, cloneFrom?: { id: string; name: string }): Promise<void> {
  const name = plan.p.name?.trim() || plan.p.email;
  const payload: AccessChangePayload = {
    accessRoleId: plan.role.id,
    roleName: plan.role.name,
    keys: plan.wanted,
    clientIds: plan.clientIds,
    gained: plan.gained,
    lost: plan.lost,
    clientsBefore: plan.clientsBefore,
  };
  // A newer request for the same person replaces the one still waiting.
  await db
    .update(accessChangeRequests)
    .set({ status: 'replaced', decidedAt: new Date(), decidedBy: ctx.userId })
    .where(and(eq(accessChangeRequests.targetUserId, plan.p.id), eq(accessChangeRequests.status, 'pending')));
  const [row] = await db
    .insert(accessChangeRequests)
    .values({ targetUserId: plan.p.id, requestedBy: ctx.userId, kind: cloneFrom ? 'clone' : 'set', cloneFrom: cloneFrom?.id ?? null, payload })
    .returning({ id: accessChangeRequests.id });
  await recordAuditEvent(ctx, {
    action: 'access.person.request',
    summary: `Asked to change access for ${name}: role ${plan.role.name}`,
    metadata: { requestId: row.id, userId: plan.p.id, roleId: plan.role.id, gained: plan.gained, lost: plan.lost, clientIds: plan.clientIds },
  });
  const approvers = await db
    .select({ id: profiles.id })
    .from(profiles)
    .where(and(eq(profiles.role, 'super_admin'), eq(profiles.status, 'active')));
  // The bell only: an in-app row, never an email or a WhatsApp message.
  await createNotificationsForUsers(
    approvers.map((a) => ({
      userId: a.id,
      kind: 'access.change' as const,
      title: 'Access change to approve',
      body: `${ctx.name} asked to change access for ${name}`,
      engagementId: '',
      companyName: '',
      href: '/app/super/settings?tab=roles',
      actorId: ctx.userId,
      actorName: ctx.name,
    })),
  ).catch((err) => console.warn('[access] approver notice failed', err instanceof Error ? err.message : err));
}

/**
 * Copy one person's access (role, boxes and client limit) to another person in one step. Same
 * rules as `setPersonAccess`, so a firm admin's copy waits for the super admin too. Between
 * levels, a system role becomes the target level's system role and the boxes are cut to what the
 * target level allows; a client limit is dropped for a whole-firm target.
 */
export async function clonePersonAccess(ctx: AuthContext, targetUserId: string, fromUserId: string): Promise<PersonAccess> {
  assertAccessEditor(ctx);
  if (targetUserId === fromUserId) throw new AccessError('Pick another person to copy from');
  const from = await getPersonAccess(ctx, fromUserId);
  const target = await loadPerson(targetUserId);
  const level = target ? accessLevelOf(target.role) : null;
  if (!target || !level) throw new AccessError('Person not found', 404);
  const [fromRole] = await db.select({ systemKey: accessRoles.systemKey }).from(accessRoles).where(eq(accessRoles.id, from.accessRoleId)).limit(1);
  const accessRoleId = fromRole?.systemKey && fromRole.systemKey !== level ? (await roleFor(null, level)).id : from.accessRoleId;
  return setPersonAccess(
    ctx,
    targetUserId,
    { accessRoleId, keys: from.keys, clientIds: level === 'admin' ? null : from.clientIds },
    { cloneFrom: { id: from.userId, name: from.name } },
  );
}

/** Access changes, newest first: the waiting ones, or one person's. Firm admins and the super admin. */
export async function listAccessChanges(
  ctx: AuthContext,
  filter: { status?: 'pending'; targetUserId?: string; limit?: number } = {},
): Promise<AccessChangeRow[]> {
  assertAccessEditor(ctx);
  const rows = await db
    .select()
    .from(accessChangeRequests)
    .where(
      and(
        filter.status ? eq(accessChangeRequests.status, filter.status) : undefined,
        filter.targetUserId ? eq(accessChangeRequests.targetUserId, filter.targetUserId) : undefined,
      ),
    )
    .orderBy(desc(accessChangeRequests.createdAt))
    .limit(filter.limit ?? 50);
  if (rows.length === 0) return [];
  const ids = [...new Set(rows.flatMap((r) => [r.targetUserId, r.requestedBy, ...(r.cloneFrom ? [r.cloneFrom] : [])]))];
  const people = await db.select({ id: profiles.id, name: profiles.name, email: profiles.email }).from(profiles).where(inArray(profiles.id, ids));
  const nameOf = new Map(people.map((x) => [x.id, x.name?.trim() || x.email]));
  return rows.map((r) => {
    const payload = r.payload as AccessChangePayload;
    return {
      id: r.id,
      targetUserId: r.targetUserId,
      targetName: nameOf.get(r.targetUserId) ?? 'Unknown person',
      requestedBy: r.requestedBy,
      requestedByName: nameOf.get(r.requestedBy) ?? 'Unknown person',
      kind: r.kind === 'clone' ? 'clone' : 'set',
      cloneFromName: r.cloneFrom ? (nameOf.get(r.cloneFrom) ?? null) : null,
      status: r.status as AccessChangeRow['status'],
      roleName: payload.roleName,
      gained: payload.gained ?? [],
      lost: payload.lost ?? [],
      clientIds: payload.clientIds ?? null,
      clientsBefore: payload.clientsBefore ?? null,
      note: r.note,
      createdAt: r.createdAt.toISOString(),
      decidedAt: r.decidedAt?.toISOString() ?? null,
    };
  });
}

/**
 * The super admin approves or rejects a waiting change. Approving checks it again against the
 * person as they are now and applies it; nobody decides their own request.
 */
export async function decideAccessChange(
  ctx: AuthContext,
  id: string,
  decision: 'approve' | 'reject',
  note?: string | null,
): Promise<AccessChangeRow> {
  assertAccessEditor(ctx);
  if (ctx.role !== 'super_admin') throw new AccessError('Only the super admin approves access changes', 403);
  const [req] = await db.select().from(accessChangeRequests).where(eq(accessChangeRequests.id, id)).limit(1);
  if (!req) throw new AccessError('Request not found', 404);
  if (req.status !== 'pending') throw new AccessError('This request was already decided', 409);
  if (req.requestedBy === ctx.userId) throw new AccessError('You cannot decide your own request', 403);
  const payload = req.payload as AccessChangePayload;
  if (decision === 'approve') {
    const plan = await planPersonAccess(ctx, req.targetUserId, { accessRoleId: payload.accessRoleId, keys: payload.keys, clientIds: payload.clientIds });
    await applyPlan(ctx, plan, { requestId: id, requestedBy: req.requestedBy });
  }
  const cleanNote = note?.trim().slice(0, 500) || null;
  // Decide only while still pending, so two clicks never apply or answer twice.
  const [updated] = await db
    .update(accessChangeRequests)
    .set({ status: decision === 'approve' ? 'approved' : 'rejected', decidedBy: ctx.userId, decidedAt: new Date(), note: cleanNote })
    .where(and(eq(accessChangeRequests.id, id), eq(accessChangeRequests.status, 'pending')))
    .returning({ id: accessChangeRequests.id });
  if (!updated) throw new AccessError('This request was already decided', 409);
  if (decision === 'reject') {
    await recordAuditEvent(ctx, { action: 'access.person.reject', summary: 'Rejected an access change', metadata: { requestId: id, userId: req.targetUserId, note: cleanNote } });
  }
  const [row] = await listAccessChanges(ctx, { targetUserId: req.targetUserId, limit: 20 }).then((rows) => rows.filter((r) => r.id === id));
  await createNotificationsForUsers([
    {
      userId: req.requestedBy,
      kind: 'access.change',
      title: decision === 'approve' ? 'Access change approved' : 'Access change rejected',
      body: `${row?.targetName ?? 'The person'}: role ${payload.roleName}${cleanNote ? ` · ${cleanNote}` : ''}`,
      engagementId: '',
      companyName: '',
      href: '/app/admin/firm-settings?tab=roles',
      actorId: ctx.userId,
      actorName: ctx.name,
    },
  ]).catch((err) => console.warn('[access] decision notice failed', err instanceof Error ? err.message : err));
  return row!;
}

/** View as (roles plus): who the admin may view as, checked and audited before the cookie is set. */
export async function startViewAs(ctx: AuthContext, userId: string): Promise<{ userId: string; name: string; role: string }> {
  assertNotDemo(ctx);
  if (!isFirmWideAdmin(ctx.role)) throw new AccessError('Only firm admins can view as someone', 403);
  if (ctx.viewAs) throw new AccessError('Stop the current view first', 409);
  if (userId === ctx.userId) throw new AccessError('Pick someone else');
  const p = await loadPerson(userId);
  if (!p || p.status !== 'active') throw new AccessError('Person not found', 404);
  if (!mayViewAs(ctx.role, p.role)) throw new AccessError('You cannot view as this person', 403);
  const name = p.name?.trim() || p.email;
  await recordAuditEvent(ctx, { action: 'access.view_as.start', summary: `Started viewing as ${name} (read only)`, metadata: { userId, role: p.role } });
  return { userId: p.id, name, role: p.role };
}

/** View as (roles plus): the viewed person as the shell needs them, or null when not viewable. */
export async function getStaffPersonCard(
  ctx: AuthContext,
  userId: string,
): Promise<{ id: string; name: string; email: string; role: string; internId: string | null } | null> {
  if (!isFirmWideAdmin(ctx.role)) return null;
  const [p] = await db
    .select({ id: profiles.id, name: profiles.name, email: profiles.email, role: profiles.role, internId: profiles.internId, status: profiles.status })
    .from(profiles)
    .where(eq(profiles.id, userId))
    .limit(1);
  if (!p || p.status !== 'active' || !mayViewAs(ctx.role, p.role)) return null;
  return { id: p.id, name: p.name?.trim() || p.email, email: p.email, role: p.role, internId: p.internId };
}

/** View as (roles plus): the stop, audited. */
export async function stopViewAs(ctx: AuthContext, userId: string | null): Promise<void> {
  await recordAuditEvent(ctx, { action: 'access.view_as.stop', summary: 'Stopped viewing as someone', metadata: { userId } });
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
