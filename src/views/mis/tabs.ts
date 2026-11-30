/** The MIS page's tabs, in order (docs/specs/mis/PLAN.md, section 6). Tabs join the list as they are built. */
export type MisTab = 'dashboard' | 'salaries' | 'employees' | 'uploads' | 'versions' | 'sent';

export const MIS_TABS: Array<{ key: MisTab; label: string }> = [
  { key: 'dashboard', label: 'Dashboard' },
  { key: 'salaries', label: 'Salaries' },
  { key: 'employees', label: 'Employees' },
  { key: 'uploads', label: 'Uploads' },
  { key: 'versions', label: 'Versions' },
  { key: 'sent', label: 'Sent' },
];
