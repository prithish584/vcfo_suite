/** The MIS page's tabs, in order (docs/specs/mis/PLAN.md, section 6). Tabs join the list as they are built. */
export type MisTab = 'dashboard' | 'employees' | 'uploads';

export const MIS_TABS: Array<{ key: MisTab; label: string }> = [
  { key: 'dashboard', label: 'Dashboard' },
  { key: 'employees', label: 'Employees' },
  { key: 'uploads', label: 'Uploads' },
];
