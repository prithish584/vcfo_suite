/**
 * `partner` (3 Nov 2026, docs/specs/receivables/PLAN.md): a client's partner who reads their own
 * receivables at /receivables. Like `developer`, the guards refuse it everywhere except the
 * routes that ask for it (`requirePartner`), because many repositories predate it.
 */
export type Role = 'super_admin' | 'admin' | 'manager' | 'intern' | 'client' | 'developer' | 'partner';
export type DbRole = Role;

/** User-facing role labels. */
export const ROLE_UI_LABEL: Record<Role, string> = {
  super_admin: 'Super admin',
  admin: 'Admin',
  manager: 'Manager',
  intern: 'Project lead',
  client: 'Client',
  developer: 'Developer',
  partner: 'Client partner',
};

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  initials: string;
  /** Same-origin `/api/account/avatar?v=…` when the user has a photo. */
  imageUrl?: string | null;
  clientId?: string;
  internId?: string;
  /**
   * Roles plus: set while a firm admin views the app as this person (read only). `by` is the
   * admin's own name; the shell shows a banner with Stop.
   */
  viewAs?: { byName: string; expiresAt: string };
}

/** DB role and app role are 1:1 after the four-role split. */
export function mapDbRoleToAppRole(dbRole: DbRole): Role {
  return dbRole;
}

const DB_ROLES: readonly DbRole[] = [
  'super_admin',
  'admin',
  'manager',
  'intern',
  'client',
  'developer',
  'partner',
];

export function isValidDbRole(role: string): role is DbRole {
  return (DB_ROLES as readonly string[]).includes(role);
}

export function initialsFromName(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

/** Firm-wide admins (super admin + firm admin). */
export function isFirmWideAdmin(role: Role | string | undefined): boolean {
  return role === 'super_admin' || role === 'admin';
}

/** Firm admin or project manager (shared create/approve surfaces). */
export function isAdminOrManager(role: Role | string | undefined): boolean {
  return isFirmWideAdmin(role) || role === 'manager';
}

/** The firm's staff roles: the people Ask VCFO's tools and actions serve. */
export const STAFF_ROLES = ['super_admin', 'admin', 'manager', 'intern'] as const;

/** True for a staff role (not a client, developer or partner). */
export function isStaffRole(role: Role | string | undefined): boolean {
  return (STAFF_ROLES as readonly string[]).includes(role ?? '');
}

/**
 * The person's context for the read tools in Ask VCFO (loop/DECISIONS.md #8, C2 (a)). Staff ask the
 * chat about any firm client, so the copy carries `chat: true` and the repositories read firm-wide
 * for it (`readsFirmWide`). A client's context comes back unchanged. Only read tools take this
 * copy; actions and every write keep the person's own context and scope.
 */
export function chatScope<T extends { role: string; chat?: boolean; clientScope?: readonly string[] }>(ctx: T): T {
  // Roles plus: a person limited to chosen clients keeps that limit in the chat too.
  if (ctx.clientScope) return ctx;
  return isStaffRole(ctx.role) ? { ...ctx, chat: true } : ctx;
}

/** True when a repository read is firm-wide: a firm admin, or staff reading through the chat. */
export function readsFirmWide(ctx: { role: string; chat?: boolean }): boolean {
  return isFirmWideAdmin(ctx.role) || (ctx.chat === true && isStaffRole(ctx.role));
}
