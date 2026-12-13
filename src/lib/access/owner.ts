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
