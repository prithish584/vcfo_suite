/**
 * The MIS page's tabs, in order (docs/specs/mis/PLAN.md, section 6). Tabs join the list as they are
 * built. The uploads live on the Dashboard (owner, 1 Dec 2026), so an old `?tab=uploads` link opens
 * the Dashboard.
 */
export type MisTab = 'dashboard' | 'salaries' | 'employees' | 'versions' | 'sent';

export const MIS_TABS: Array<{ key: MisTab; label: string }> = [
  { key: 'dashboard', label: 'Dashboard' },
  { key: 'salaries', label: 'Salaries' },
  { key: 'employees', label: 'Employees' },
  { key: 'versions', label: 'Versions' },
  { key: 'sent', label: 'Sent' },
];
