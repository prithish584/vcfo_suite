import 'server-only';
import { cookies } from 'next/headers';
import { auth } from './config';
import { eq } from 'drizzle-orm';
import { db } from '@/db/client';
import { profiles } from '@/db/schema';
import { isFirmWideAdmin, isValidDbRole } from '@/lib/auth';
import { systemIsSessionActive, systemTouchLastSeen } from '@/db/repositories/user-sessions';
import { demoEnabled, isDemoScope } from '@/db/demo-scope';
import { PASSWORD_CHANGE_REQUIRED, effectiveMustChangePassword } from '@/lib/password/policy';
import { systemAccessRole } from '@/db/repositories/access';
import { accessLevelOf, can, effectiveAccess } from '@/lib/access/effective';
import { keyForApiRequest } from '@/lib/access/paths';
import { boxPasses } from '@/lib/access/box-pass';
import { ACCESS_PATH_HEADER, ACCESS_METHOD_HEADER } from '@/lib/access/headers';
import { VIEW_AS_COOKIE, mayViewAs } from '@/lib/access/view-as-cookie';
import { verifyViewAs } from '@/lib/access/view-as';
import { isUuid } from '@/lib/slug';

/**
 * Role guards for API routes and server actions.
 *
 * Roles (DB + session):
 *   - super_admin = bird's-eye (firm + client)
 *   - admin       = firm Admin (all engagements)
 *   - manager     = Project Manager (scoped by engagements.manager_id)
 *   - intern      = Project Lead
 *   - client      = client portal user
 *   - developer   = developer console only; every guard except
 *                   `requireDeveloper` refuses it, so no repository ever runs
 *                   for a developer (G-01)
 *
 * Tenant scoping lives in repositories (Path A), not RLS.
 *
 * Role/scoping ids are re-read from `profiles` on each request so a stale JWT
 * (or Auth.js dropping custom credential fields) cannot block client submits.
 *
 * Sessions (G-25): the JWT carries `sid`, the id of the `user_sessions` row made
 * at sign-in. A request whose row is revoked (Profile › "Sign out" on a device,
 * or "Sign out everywhere else") gets no context. A token without `sid`, issued
 * before devices were tracked, keeps working until it expires. Each request
 * also writes `last_seen_at` on the profile and the device, at most every five
 * minutes. None of this runs in the edge proxy, which never touches the database.
 *
 * Password change (audit I-058): while `profiles.must_change_password` is true, every guard
 * answers 403 `password_change_required`. Only `requirePasswordChangeAccess` (the
 * change-password route) lets the person through. Auth.js routes and sign-out use no guard.
 * A session from a Microsoft sign-in is never refused for this (H1).
 */

export type AppRole = 'super_admin' | 'admin' | 'manager' | 'intern' | 'client' | 'developer' | 'partner';

export interface AuthContext {
  userId: string;
  email: string;
  name: string;
  role: AppRole;
  /** Scoping key for interns (was my_intern_id() in RLS). */
  internId?: string;
  /** Scoping key for clients (was my_client_id() in RLS). */
  clientId?: string;
  /** The `user_sessions` row of this device; absent on tokens issued before G-25. */
  sessionId?: string;
  /**
   * A shared demo login (`profiles.is_demo`, src/lib/demo-logins.ts). It lives in the demo
   * database (PLAN H2), so every role sees only demo data; account, user-management,
   * integration and outbound actions still refuse it.
   */
  demo?: boolean;
  /**
   * Set only by `chatScope` (src/lib/auth.ts) on the copy Ask VCFO's read tools use: staff read
   * firm-wide in chat (loop/DECISIONS.md #8). Never set on a context that writes.
   */
  chat?: boolean;
  /**
   * Firm-wide admins only: the `vcfo_show_demo=1` cookie is set, so staff lists include records
   * flagged `is_demo` (leftover demo and test data) instead of leaving them out.
   */
  showDemo?: boolean;
  /**
   * The module keys this staff person holds (src/lib/access/catalog.ts), for example `mis.view`.
   * Every key for the super admin; absent for clients, partners and developers, whom the catalog
   * does not cover. Check it with `can(ctx, key)` from src/lib/access/effective.ts.
   */
  access?: readonly string[];
  /**
   * Roles plus (owner Q4): the engagements (database ids) this manager or project lead is limited
   * to, on top of their level's scope. Absent means no limit. The engagement scope (`scopeFor`,
   * `assertEngagementAccess`) applies it, so every repository that reads through it does too.
   */
  clientScope?: readonly string[];
  /**
   * Roles plus (owner Q4): set while a firm admin views the app as this person. The context is the
   * viewed person's (their scope and keys), `viewAs` names the admin who is looking. The guard
   * refuses every write, and audit rows name the admin (src/db/repositories/audit-events.ts).
   */
  viewAs?: { userId: string; name: string; email: string; role: AppRole };
  /**
   * Zoho profiles (Z5): the profile this staff person works under (`access_roles`), for the audit
   * log. Absent for the super admin, clients, partners and developers.
   */
  profile?: { id: string; name: string };
  /**
   * Zoho profiles (Z5): the box that let this API request through, set by the guard. `byBox` is
   * true when the box opened a role guard that the role alone would not pass (box-pass.ts). Every
   * audit row written for the request carries it (src/db/repositories/audit-events.ts).
   */
  gate?: { box: string; byBox: boolean };
}

type Ok = { ok: true; ctx: AuthContext };
type Err = { ok: false; status: 401 | 403; error: string };
export type GuardResult = Ok | Err;

/*
 * One page load fires about ten API calls at once, and each guard read the profile row and the
 * session row again (finding 14 of the 2026-11-04 audit). The lookup is shared for a few seconds
 * per person and device, so those calls cost one pair of queries. The promise itself is kept, so
 * calls that arrive together wait on the same queries.
 * shortcut: a disabled person or a revoked device is let in for up to LOOKUP_TTL_MS more; drop
 * the memo if instant revocation is ever required.
 */
const LOOKUP_TTL_MS = 3_000;
type PersonLookup = {
  row:
    | {
        id: string;
        email: string;
        name: string | null;
        role: string;
        internId: string | null;
        clientId: string | null;
        status: string;
        isDemo: boolean | null;
        mustChangePassword: boolean | null;
        accessClientIds?: string[] | null;
      }
    | undefined;
  sessionActive: boolean;
  /** The person's module keys; null outside the catalog (clients, partners, developers). */
  access: string[] | null;
  /** The profile they work under (Z5); null for the super admin and outside the catalog. */
  profile: { id: string; name: string } | null;
};
const lookups = new Map<string, { at: number; value: Promise<PersonLookup> }>();

function lookupPerson(userId: string, sid: string | undefined, demo: boolean): Promise<PersonLookup> {
  const key = `${demo ? 'demo' : 'main'}:${userId}:${sid ?? ''}`;
  const now = Date.now();
  const hit = lookups.get(key);
  if (hit && now - hit.at < LOOKUP_TTL_MS) return hit.value;
  if (lookups.size > 1000) {
    for (const [k, v] of lookups) if (now - v.at >= LOOKUP_TTL_MS) lookups.delete(k);
  }
  const value = Promise.all([
    db
      .select({
        id: profiles.id,
        email: profiles.email,
        name: profiles.name,
        role: profiles.role,
        internId: profiles.internId,
        clientId: profiles.clientId,
        status: profiles.status,
        isDemo: profiles.isDemo,
        mustChangePassword: profiles.mustChangePassword,
        accessRoleId: profiles.accessRoleId,
        accessAdded: profiles.accessAdded,
        accessRemoved: profiles.accessRemoved,
        accessClientIds: profiles.accessClientIds,
      })
      .from(profiles)
      .where(eq(profiles.id, userId))
      .limit(1),
    sid ? systemIsSessionActive(sid, userId) : Promise.resolve(true),
  ]).then(async ([[row], sessionActive]) => ({ row, sessionActive, ...(row ? await loadAccess(row) : { access: null, profile: null }) }));
  lookups.set(key, { at: now, value });
  // A failed lookup is not kept, so the next call tries again.
  value.catch(() => lookups.delete(key));
  return value;
}

/** The person's module keys from their level, access role and own boxes, and the profile (Z5). */
async function loadAccess(row: {
  role: string;
  accessRoleId?: string | null;
  accessAdded?: string[] | null;
  accessRemoved?: string[] | null;
}): Promise<Pick<PersonLookup, 'access' | 'profile'>> {
  if (row.role === 'super_admin') return { access: effectiveAccess({ role: row.role, roleKeys: [] }), profile: null };
  const level = accessLevelOf(row.role);
  if (!level) return { access: null, profile: null };
  const role = await systemAccessRole(row.accessRoleId ?? null, level);
  return {
    access: effectiveAccess({ role: row.role, roleKeys: role?.keys ?? null, added: row.accessAdded, removed: row.accessRemoved }),
    profile: role ? { id: role.id, name: role.name } : null,
  };
}

/**
 * The API path and the module key the current request needs, from the path and method the proxy
 * stamped on it (proxy.ts). Both null outside a request or for a page; the key is null for a core
 * API path.
 */
async function requestAccessTarget(): Promise<{ path: string | null; key: string | null }> {
  try {
    const { headers } = await import('next/headers');
    const h = await headers();
    const path = h.get(ACCESS_PATH_HEADER);
    if (!path || !path.startsWith('/api/')) return { path: null, key: null };
    return { path, key: keyForApiRequest(path, h.get(ACCESS_METHOD_HEADER) ?? 'GET') };
  } catch {
    return { path: null, key: null };
  }
}

/** The module key the current API request needs; null outside a request, for a page, or a core path. */
async function requestAccessKey(): Promise<string | null> {
  return (await requestAccessTarget()).key;
}

/**
 * Zoho profiles (Z4): true when the person's profile holds this request's box and the box opens the
 * role guard that refused them (src/lib/access/box-pass.ts). Only for an API request.
 */
async function passesByBox(ctx: AuthContext): Promise<boolean> {
  const { path, key } = await requestAccessTarget();
  return boxPasses(ctx, key, path);
}

/** The context marked as let through by its box (Z5), so the audit row says so. */
function openedByBox(ctx: AuthContext): AuthContext {
  return ctx.gate ? { ...ctx, gate: { ...ctx.gate, byBox: true } } : ctx;
}

/** The request's method as the proxy stamped it on an API call, upper case; null outside an API call. */
async function requestMethod(): Promise<string | null> {
  try {
    const { headers } = await import('next/headers');
    const h = await headers();
    return h.get(ACCESS_METHOD_HEADER)?.toUpperCase() ?? null;
  } catch {
    return null;
  }
}

/** The 403 for a module the person was not given (docs/specs/access-control/PLAN.md). */
function noModuleAccess(key: string): Err {
  return { ok: false, status: 403, error: `no_access:${key}` };
}

/** Forget every shared lookup (tests, and anything that must see a change at once). */
export function clearGuardLookups(): void {
  lookups.clear();
}

/**
 * The signed-in person, or null. A developer gets null here unless the caller is
 * `requireDeveloper`, and a client partner unless the caller is `requirePartner` (or their own
 * account), because the repositories were written for the five firm and client roles and some
 * treat an unknown role as firm-wide.
 */
type ContextOptions = {
  allowDeveloper?: boolean;
  allowPartner?: boolean;
  allowPasswordChange?: boolean;
  /** The signed-in admin's own context, never the person they view as (the view-as routes). */
  real?: boolean;
};

/** The 403 for a write while an admin views the app as someone (roles plus). */
export const VIEW_AS_READ_ONLY = 'view_as_read_only';

/** The 403 every guard sends while the person must still change the password (audit I-058). */
const PASSWORD_CHANGE_REFUSAL: Err = { ok: false, status: 403, error: PASSWORD_CHANGE_REQUIRED };
const NOT_AUTHENTICATED: Err = { ok: false, status: 401, error: 'Not authenticated' };

/**
 * The signed-in person as a guard result: 401 when there is none, 403 `password_change_required`
 * when they must still change the password (unless `allowPasswordChange`), otherwise the context.
 */
async function signedIn(opts: ContextOptions = {}): Promise<GuardResult> {
  const found = await currentContext(opts);
  if (!found) return NOT_AUTHENTICATED;
  if (found.mustChangePassword && !opts.allowPasswordChange) return PASSWORD_CHANGE_REFUSAL;
  // View as (roles plus): read only. Any write method is refused before the route runs. A page
  // render carries no method header and only reads; there are no server actions in this app.
  if (found.ctx.viewAs) {
    const method = await requestMethod();
    if (method && method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') return { ok: false, status: 403, error: VIEW_AS_READ_ONLY };
  }
  // The module gate: one check for every API route, from the catalog's path rules.
  const key = await requestAccessKey();
  if (key && !can(found.ctx, key)) return noModuleAccess(key);
  // Zoho profiles (Z5): the box that let the request through goes on every audit row it writes.
  if (key && accessLevelOf(found.ctx.role)) return { ok: true, ctx: { ...found.ctx, gate: { box: key, byBox: false } } };
  return { ok: true, ctx: found.ctx };
}

async function currentContext(opts: ContextOptions = {}): Promise<{ ctx: AuthContext; mustChangePassword: boolean } | null> {
  const session = await auth();
  const u = session?.user as
    | {
        id?: string;
        email?: string;
        name?: string;
        role?: string;
        internId?: string;
        clientId?: string;
        sid?: string;
        demo?: boolean;
        /** 'microsoft' after a Microsoft sign-in; set only inside the signed session token. */
        authMethod?: string;
      }
    | undefined;
  if (!u?.id) return null;
  const sid = typeof u.sid === 'string' && u.sid ? u.sid : undefined;

  // PLAN H2: a demo session must be inside the demo scope (src/db/demo-scope.ts), which sends
  // every query of this request to the demo database. The scope comes from the same session
  // token, so they agree; if they ever do not, or the demo database is switched off, refuse
  // rather than read the main database for a demo login.
  const demo = u.demo === true;
  if (demo !== (await isDemoScope())) return null;
  if (demo && !demoEnabled()) return null;

  // Prefer live profile row over JWT custom claims (source of truth).
  const { row, sessionActive, access, profile } = await lookupPerson(u.id, sid, demo);

  if (!sessionActive) return null;
  if (!row || row.status !== 'active') return null;
  if (!isValidDbRole(row.role)) return null;
  if (row.role === 'intern' && !row.internId?.trim()) return null;
  if (row.role === 'developer' && !opts.allowDeveloper) return null;
  if (row.role === 'partner' && !opts.allowPartner) return null;
  // The session and the database row must agree: a demo profile is only ever found in the
  // demo database, and a real session never reads one.
  if (Boolean(row.isDemo) !== demo) return null;

  // Throttled inside and never throws, so it does not hold up the request.
  void systemTouchLastSeen(row.id, sid);

  const ctx: AuthContext = {
    userId: row.id,
    email: row.email ?? u.email ?? '',
    name: row.name?.trim() || u.name || row.email.split('@')[0] || 'User',
    role: row.role,
    internId: row.internId ?? undefined,
    clientId: row.clientId ?? undefined,
    sessionId: sid,
    ...(row.isDemo ? { demo: true } : {}),
    ...((await showDemoRequested(row.role)) ? { showDemo: true } : {}),
    ...(access ? { access } : {}),
    ...(profile ? { profile } : {}),
    ...clientScopeOf(row),
  };
  // Never for a demo login (one shared password) or a Microsoft sign-in (H1: no password used).
  const mustChangePassword = effectiveMustChangePassword({
    flag: row.mustChangePassword,
    isDemo: row.isDemo,
    authMethod: u.authMethod,
  });
  if (!opts.real && isFirmWideAdmin(row.role)) {
    const viewed = await viewAsContext(ctx, demo);
    if (viewed) return { ctx: viewed, mustChangePassword };
  }
  return { ctx, mustChangePassword };
}

/**
 * SYSTEM READER — the context of a person signed in through the MCP link (Dec 2026,
 * `src/lib/mcp-oauth/`), where a bearer token names the person and their `user_sessions` row
 * instead of an Auth.js cookie. Built exactly as `currentContext` builds it: an active profile,
 * a known role, a project lead with an intern id, no developer or partner, the main database only
 * (never a demo login), the device row not revoked, the person's module keys and their client limit.
 * Null while the person must change the password. Never a view-as context.
 *
 * `sid` is optional only for the shared-key path, which names a person by email and has no device row.
 */
export async function systemTokenContext(userId: string, sid?: string): Promise<AuthContext | null> {
  if (!isUuid(userId) || (sid !== undefined && !isUuid(sid))) return null;
  const { row, sessionActive, access, profile } = await lookupPerson(userId, sid, false);
  if (!sessionActive) return null;
  if (!row || row.status !== 'active') return null;
  if (!isValidDbRole(row.role)) return null;
  if (row.role === 'intern' && !row.internId?.trim()) return null;
  if (row.role === 'developer' || row.role === 'partner') return null;
  if (row.isDemo) return null;
  if (effectiveMustChangePassword({ flag: row.mustChangePassword, isDemo: row.isDemo })) return null;
  return {
    userId: row.id,
    email: row.email ?? '',
    name: row.name?.trim() || row.email.split('@')[0] || 'User',
    role: row.role,
    internId: row.internId ?? undefined,
    clientId: row.clientId ?? undefined,
    ...(sid ? { sessionId: sid } : {}),
    ...(access ? { access } : {}),
    ...(profile ? { profile } : {}),
    ...clientScopeOf(row),
  };
}

/** The client limit of a manager or project lead, as a context field (roles plus). */
function clientScopeOf(row: { role: string; accessClientIds?: string[] | null }): Pick<AuthContext, 'clientScope'> {
  if (row.role !== 'manager' && row.role !== 'intern') return {};
  return Array.isArray(row.accessClientIds) ? { clientScope: row.accessClientIds } : {};
}

/**
 * View as (roles plus): when the signed-in firm admin holds a valid view-as cookie, the viewed
 * person's context with `viewAs` naming the admin. Null when there is no cookie, it does not check
 * out, or the viewed person is no longer an active person the admin may view.
 */
async function viewAsContext(real: AuthContext, demo: boolean): Promise<AuthContext | null> {
  let raw: string | undefined;
  try {
    raw = (await cookies()).get(VIEW_AS_COOKIE)?.value;
  } catch {
    return null;
  }
  if (!raw) return null;
  const p = verifyViewAs(raw, { id: real.userId, role: real.role });
  if (!p) return null;
  const { row, access } = await lookupPerson(p.t, undefined, demo);
  if (!row || row.status !== 'active' || row.role !== p.r || !mayViewAs(real.role, row.role)) return null;
  if (Boolean(row.isDemo) !== demo) return null;
  if (row.role === 'intern' && !row.internId?.trim()) return null;
  return {
    userId: row.id,
    email: row.email,
    name: row.name?.trim() || row.email.split('@')[0] || 'User',
    role: row.role as AppRole,
    internId: row.internId ?? undefined,
    clientId: row.clientId ?? undefined,
    ...(row.isDemo ? { demo: true } : {}),
    ...(access ? { access } : {}),
    ...clientScopeOf(row),
    viewAs: { userId: real.userId, name: real.name, email: real.email, role: real.role },
  };
}

/** The firm-wide admin switch for leftover demo records: the `vcfo_show_demo=1` cookie. */
export const SHOW_DEMO_COOKIE = 'vcfo_show_demo';
async function showDemoRequested(role: string): Promise<boolean> {
  if (!isFirmWideAdmin(role)) return false;
  try {
    return (await cookies()).get(SHOW_DEMO_COOKIE)?.value === '1';
  } catch {
    return false; // outside a request (scripts, jobs): the lists stay clean
  }
}

/** Any authenticated user. */
export async function requireAuth(): Promise<GuardResult> {
  return signedIn();
}

/** Require a specific role. */
export async function requireRole(role: AppRole): Promise<GuardResult> {
  const g = await signedIn();
  if (g.ok === false) return g;
  const { ctx } = g;
  if (ctx.role !== role && !(role === 'admin' && ctx.role === 'super_admin')) {
    return { ok: false, status: 403, error: `Requires ${role} role` };
  }
  return { ok: true, ctx };
}

/** Firm Admin or Super Admin. */
export async function requireAdmin(): Promise<GuardResult> {
  const g = await signedIn();
  if (g.ok === false) return g;
  const { ctx } = g;
  if (isFirmWideAdmin(ctx.role)) return { ok: true, ctx };
  if (await passesByBox(ctx)) return { ok: true, ctx: openedByBox(ctx) };
  return { ok: false, status: 403, error: 'Requires admin role' };
}

/**
 * The view-as routes only (roles plus): the signed-in firm admin's own context, never the person
 * they view as, so they can always see and stop a view.
 */
export async function requireRealAdmin(): Promise<GuardResult> {
  const g = await signedIn({ real: true });
  if (g.ok === false) return g;
  if (!isFirmWideAdmin(g.ctx.role)) return { ok: false, status: 403, error: 'Requires admin role' };
  return g;
}

/** Firm Admin, Super Admin, or Project Manager. */
export async function requireAdminOrManager(): Promise<GuardResult> {
  return requireAnyRole('super_admin', 'admin', 'manager');
}

/** Any staff role: super admin, admin, manager or project lead. Clients, developers and partners get 403. */
export async function requireStaff(): Promise<GuardResult> {
  return requireAnyRole('admin', 'manager', 'intern');
}

/** Super Admin only. */
export async function requireSuperAdmin(): Promise<GuardResult> {
  return requireRole('super_admin');
}

/** One of several roles. Super Admin satisfies `admin` the same way `requireRole('admin')` does. */
export async function requireAnyRole(...roles: AppRole[]): Promise<GuardResult> {
  const g = await signedIn();
  if (g.ok === false) return g;
  const { ctx } = g;
  if (roles.includes(ctx.role)) return { ok: true, ctx };
  if (ctx.role === 'super_admin' && roles.includes('admin')) return { ok: true, ctx };
  // Zoho profiles (Z4): a box the profile holds opens a staff role guard for its own module.
  if (roles.some((r) => r === 'admin' || r === 'manager') && (await passesByBox(ctx))) return { ok: true, ctx: openedByBox(ctx) };
  return { ok: false, status: 403, error: `Requires one of: ${roles.join(', ')}` };
}

/**
 * Any signed-in person, developers included. Only for routes that touch the
 * caller's own account (devices, two-step sign-in, notification preferences)
 * and never reach a tenant-scoped repository.
 */
export async function requireOwnAccount(): Promise<GuardResult> {
  return signedIn({ allowDeveloper: true, allowPartner: true });
}

/**
 * The change-password route only (audit I-058): any signed-in person, including one who must
 * still change the password. Every other guard refuses that person with 403.
 */
export async function requirePasswordChangeAccess(): Promise<GuardResult> {
  return signedIn({ allowDeveloper: true, allowPartner: true, allowPasswordChange: true });
}

/**
 * The signed-in person of any role, or null when signed out. Only for a page or route whose own
 * rule decides who may see it without a tenant-scoped repository: the shared receivables views,
 * where `systemOpenShareLink` applies the link's visibility rule to this viewer.
 */
export async function optionalViewer(): Promise<AuthContext | null> {
  const g = await signedIn({ allowDeveloper: true, allowPartner: true });
  return g.ok ? g.ctx : null;
}

/** The receivables client partner pages (/receivables): a signed-in `partner` only. */
export async function requirePartner(): Promise<GuardResult> {
  const g = await signedIn({ allowPartner: true });
  if (g.ok === false) return g;
  const { ctx } = g;
  if (ctx.role !== 'partner') return { ok: false, status: 403, error: 'Requires a client partner login' };
  return { ok: true, ctx };
}

/** Developer console: a developer or the super admin. */
export async function requireDeveloper(): Promise<GuardResult> {
  const g = await signedIn({ allowDeveloper: true });
  if (g.ok === false) return g;
  const { ctx } = g;
  if (ctx.role !== 'developer' && ctx.role !== 'super_admin') {
    return { ok: false, status: 403, error: 'Requires developer role' };
  }
  return { ok: true, ctx };
}

/**
 * Developer console reads (`devRoute`, GET only): the signed-in developer as above, or, when
 * there is no session, a personal API token sent as `Authorization: Bearer vcfo_dev_…`. The
 * token is looked up by its SHA-256 hash and acts as the developer who made it, only while
 * that person is active and still a developer or super admin. Writes (`devAction`) never
 * accept a token.
 */
export async function requireDeveloperOrToken(request: Request): Promise<GuardResult> {
  const session = await requireDeveloper();
  if (session.ok === true || session.status !== 401) return session;
  const header = request.headers.get('authorization') ?? '';
  const m = /^Bearer\s+(\S+)$/i.exec(header);
  if (!m) return session;
  const { systemResolveDevToken } = await import('@/db/repositories/dev-tokens');
  const ctx = await systemResolveDevToken(m[1]);
  if (!ctx) return { ok: false, status: 401, error: 'Not authenticated' };
  return { ok: true, ctx };
}
