/** One tab of a link tab row: it opens another route (an underline tab bar across pages). */
export interface ShellTabLink {
  href: string;
  label: string;
}

/**
 * The tabs of a link row for the Documents item (Vault, Knowledge bank). The super admin has the
 * Vault only, so it gets no row.
 */
export function documentsTabs(base: string): ShellTabLink[] {
  const vault = { href: `${base}/vault`, label: 'Vault' };
  return base === '/app/super' ? [vault] : [vault, { href: `${base}/knowledge-bank`, label: 'Knowledge bank' }];
}

/** The super admin's Audit tabs: the firm log and the client log. */
export const SUPER_AUDIT_TABS: ShellTabLink[] = [
  { href: '/app/admin/audit-log', label: 'Firm' },
  { href: '/app/client/audit', label: 'Client' },
];

/**
 * The open tab for a pathname, or null when the row should not show: fewer than two tabs, or a
 * page below a tab (a document viewer, a knowledge article) that has its own header.
 */
export function activeShellTab(pathname: string, tabs: ShellTabLink[]): ShellTabLink | null {
  if (tabs.length < 2) return null;
  const path = pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;
  return tabs.find((t) => t.href === path) ?? null;
}
