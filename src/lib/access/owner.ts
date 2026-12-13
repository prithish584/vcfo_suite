import { isAdminOrManager, isFirmWideAdmin } from '@/lib/auth';

/**
 * Owner powers (docs/specs/access-control/ONE-APP.md, "What only the super admin can do").
 *
 * The super admin is the firm's owner, as in Zoho. These powers are not boxes in the access grid,
 * so nobody can be given them. The code checks them with `isOwner` in the repositories.
 *
 * Each power says whether the app has it today. A power marked `enforced: false` names a feature
 * that does not exist yet; when it is built, it must check `isOwner`.
 */

export interface OwnerPower {
  id: string;
  label: string;
  /** One short line on why only the owner holds it. */
  reason: string;
  /** True when the app has this feature and the owner check is in place. */
  enforced: boolean;
}

export const OWNER_POWERS: readonly OwnerPower[] = [
  {
    id: 'make_super_admin',
    label: 'Make another super admin, or step down',
    reason: 'Hands over the whole firm. There is always at least one super admin.',
    enforced: true,
  },
  {
    id: 'manage_admins',
    label: "Delete a firm admin's account",
    reason: 'Cannot be undone. Firm admins may create an admin, make one or move one back (13 Dec 2026).',
    enforced: true,
  },
  {
    id: 'admin_role',
    label: "Change the Admin role and an admin's own boxes",
    reason: 'An admin cannot raise their own access.',
    enforced: true,
  },
  {
    id: 'developer_console',
    label: 'Developer console',
    reason: 'Engineering access to the running app.',
    enforced: true,
  },
  {
    id: 'security_rules',
    label: 'Firm security rules (password rule, sign-in sessions)',
    reason: 'Protects every account.',
    enforced: false,
  },
  {
    id: 'delete_firm',
    label: 'Delete the firm or export all data',
    reason: 'Cannot be undone.',
    enforced: false,
  },
  {
    id: 'billing',
    label: 'Billing and plan',
    reason: 'Money.',
    enforced: false,
  },
];

/**
 * Who may create a firm admin, make a staff person a firm admin, or move a firm admin back to
 * project manager. The owner decided on 13 Dec 2026 that every firm admin may, not only the
 * super admin. Deleting a firm admin's account stays an owner power (`manage_admins`).
 */
export function mayManageAdmins(role: string | undefined | null): boolean {
  return role === 'super_admin' || role === 'admin';
}

/** True for the firm's owner. Today that is every person with the `super_admin` database role. */
export function isOwner(role: string | undefined | null): boolean {
  return role === 'super_admin';
}

/** A staff role that People and Firm settings > Add person can create. */
export type CreatableStaffRole = 'admin' | 'manager' | 'intern' | 'developer';

/**
 * The staff roles a person may create, in menu order. Firm admins and the super admin create a
 * firm admin (`mayManageAdmins`), a manager and a project lead. A manager creates project leads
 * only. Only the owner creates a developer account. The create route checks the same rules.
 */
export function creatableStaffRoles(role: string | undefined | null): CreatableStaffRole[] {
  const out: CreatableStaffRole[] = [];
  if (mayManageAdmins(role)) out.push('admin');
  if (isFirmWideAdmin(role ?? undefined)) out.push('manager');
  if (isAdminOrManager(role ?? undefined)) out.push('intern');
  if (isOwner(role)) out.push('developer');
  return out;
}

/**
 * True when the person may delete an account with this role, as far as roles go. Only the owner
 * deletes a super admin, a developer or a firm admin account (`manage_admins`). The repository
 * also checks the roster, the last super admin and the last firm admin.
 */
export function mayDeleteAccountOfRole(
  viewerRole: string | undefined | null,
  targetRole: string | undefined | null,
): boolean {
  if (targetRole === 'super_admin' || targetRole === 'developer' || targetRole === 'admin') return isOwner(viewerRole);
  if (viewerRole === 'manager') return targetRole === 'intern';
  return isFirmWideAdmin(viewerRole ?? undefined);
}
