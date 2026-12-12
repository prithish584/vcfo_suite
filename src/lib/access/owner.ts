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
    label: 'Create or remove an admin',
    reason: 'An admin cannot make more admins or remove one.',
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

/** True for the firm's owner. Today that is every person with the `super_admin` database role. */
export function isOwner(role: string | undefined | null): boolean {
  return role === 'super_admin';
}
