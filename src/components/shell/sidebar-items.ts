import type { ComponentType } from 'react';
import {
  Archive,
  PieChart,
  BadgeCheck,
  BarChart3,
  Bell,
  ListChecks,
  BookMarked,
  Bot,
  BookOpen,
  Briefcase,
  Building2,
  CalendarCheck,
  ClipboardCheck,
  ClipboardList,
  Clock,
  Columns3,
  Database,
  FileText,
  Fingerprint,
  IdCard,
  FolderClosed,
  FolderOpen,
  History as HistoryIcon,
  IndianRupee,
  Inbox,
  Landmark,
  LayoutDashboard,
  Lock,
  Mail,
  Megaphone,
  Plug,
  ScrollText,
  Calculator,
  Settings,
  ShieldCheck,
  Text as TextIcon,
  TrendingUp,
  TriangleAlert,
  UserSquare2,
  Users,
  Wallet,
} from 'lucide-react';
import type { Role } from '@/lib/auth';
import { complianceLeaves, compliancesBasePath } from '@/components/shell/compliance-nav';
import { TONE } from '@/components/shell/nav-tones';
import type { SidebarNavLeaf } from '@/components/shell/SidebarNavGroup';

/**
 * STAFF SHELL NAV DEFINITIONS — the entries each role's sidebar draws, in order. Pure data, so
 * the order, labels, icons and hrefs can be tested without rendering the shell
 * (`sidebar-items.test.ts`). `RoleSidebar` adds the folds, counts and motion.
 */

export type NavIcon = ComponentType<{ className?: string; strokeWidth?: number }>;

export interface NavItem {
  to: string;
  label: string;
  icon: NavIcon;
  badge?: number;
  /** Icon color when item is inactive — the "colorful nav" treatment. */
  iconTone?: string;
}

export interface NavGroupDef {
  id: string;
  label: string;
  icon: NavIcon;
  iconTone?: string;
  items: SidebarNavLeaf[];
  /** Pages outside the leaves that still belong to the group (a client's step pages for Incorporation). */
  activeAlso?: RegExp;
}

/** The Incorporation views a sub-item opens on the client list (`?view=`). */
export const INCORPORATION_VIEWS = ['part-a', 'part-b', 'board-resolutions', 'documents'] as const;
export type IncorporationView = (typeof INCORPORATION_VIEWS)[number];

/**
 * NV-01: Incorporation opens into Overview, SPICe+ Part A, SPICe+ Part B, Board resolutions and
 * Documents, like Compliances. Staff have no all-client page for each part, so each sub-item opens
 * the Incorporation client list with that view (the change list: "when no client is selected, a
 * sub-item opens the client list first"); a row then opens that part for the client. NV-02:
 * Overview is the Incorporation main page, and the group stays highlighted on a client's
 * incorporation pages (step, documents and board resolution).
 */
export function incorporationGroup(base: string): NavGroupDef {
  const main = `${base}/incorporation`;
  return {
    id: `incorporation:${base}`,
    label: 'Incorporation',
    icon: Landmark,
    iconTone: TONE.work,
    items: [
      { to: main, label: 'Overview', icon: Landmark, iconTone: TONE.work },
      { to: `${main}?view=part-a`, label: 'SPICe+ Part A', icon: Landmark, iconTone: TONE.work },
      { to: `${main}?view=part-b`, label: 'SPICe+ Part B', icon: Landmark, iconTone: TONE.work },
      { to: `${main}?view=board-resolutions`, label: 'Board resolutions', icon: Landmark, iconTone: TONE.work },
      { to: `${main}?view=documents`, label: 'Documents', icon: Landmark, iconTone: TONE.work },
    ],
    activeAlso: /^\/app\/(lead\/engagements\/[^/]+|(?:admin|manager|super)\/projects\/[^/]+)\/(?:step|documents|board-resolution)(?:\/|$)/,
  };
}

export type NavSectionBreak = { kind: 'break'; id: string };

export type NavEntry = NavItem | NavGroupDef | NavSectionBreak;

/** Hairline before Analytics + Audit Log so they read as a quieter tools cluster. */
const NAV_TOOLS_BREAK: NavSectionBreak = { kind: 'break', id: 'tools' };

export function isNavSectionBreak(entry: NavEntry): entry is NavSectionBreak {
  return 'kind' in entry && entry.kind === 'break';
}

export function isNavGroup(entry: NavEntry): entry is NavGroupDef {
  return 'items' in entry;
}

function docsGroup(base: string, vaultIcon: NavIcon = FolderClosed): NavGroupDef {
  return {
    id: `docs:${base}`,
    label: 'Docs',
    icon: FolderOpen,
    iconTone: TONE.files,
    items: [
      { to: `${base}/vault`, label: 'Vault', icon: vaultIcon, iconTone: TONE.files },
      { to: `${base}/knowledge-bank`, label: 'Knowledge bank', icon: BookOpen, iconTone: TONE.knowledge },
    ],
  };
}

/** Compliances → Obligations, Calendar and Filings, the same disclosure shape as Updates. */
function compliancesGroup(base: string, items: SidebarNavLeaf[] = complianceLeaves(base)): NavGroupDef {
  return {
    id: `compliances:${base}`,
    label: 'Compliances',
    icon: CalendarCheck,
    iconTone: TONE.calendar,
    items,
  };
}

function updatesGroup(base: string): NavGroupDef {
  return {
    id: `updates:${base}`,
    label: 'Updates',
    icon: Megaphone,
    iconTone: TONE.news,
    items: [
      { to: `${base}/announcements`, label: 'Announcements', icon: Megaphone, iconTone: TONE.news },
      { to: `${base}/notifications`, label: 'Notifications', icon: Bell, iconTone: TONE.work },
    ],
  };
}

/** Staff read official updates in the Updates group while the Watch flag is on. */
export function withOfficialUpdates(items: NavEntry[]): NavEntry[] {
  return items.map((entry) =>
    !isNavSectionBreak(entry) && isNavGroup(entry) && entry.id.startsWith('updates:')
      ? { ...entry, items: [...entry.items, { to: `${entry.id.slice('updates:'.length)}/watch`, label: 'Official updates', icon: Landmark, iconTone: TONE.news }] }
      : entry,
  );
}

/**
 * Card agents (docs/specs/vcfo-assist-agents/PLAN.md, docs/specs/live-portal-browser/MASTER-PLAN.md):
 * every staff role gets "Agent runs" (the control room, at `/assist-runs` so older links keep
 * working) at the top of the tools cluster; the super admin and the admin also get "Agent results"
 * right after it. Clients, partners and the developer console never do. Applied by `RoleSidebar`
 * on top of `sidebarItemsFor`, so the base lists (and their tests) stay as they are. Settings >
 * Agents is reached from Firm settings and from the Agent runs page.
 */
export function withAssistRuns(items: NavEntry[], role: Role, staffBase: string, inDevConsole = false): NavEntry[] {
  if (inDevConsole) return items;
  const base =
    role === 'super_admin' ? '/app/super' : role === 'admin' ? '/app/admin' : role === 'intern' ? '/app/lead' : role === 'manager' ? staffBase : null;
  if (!base) return items;
  const at = items.findIndex((entry) => isNavSectionBreak(entry) && entry.id === NAV_TOOLS_BREAK.id);
  const added: NavItem[] = [{ to: `${base}/assist-runs`, label: 'Agent runs', icon: Bot, iconTone: TONE.work }];
  if (role === 'super_admin' || role === 'admin') added.push({ to: `${base}/agent-results`, label: 'Agent results', icon: BarChart3, iconTone: TONE.analytics });
  return at < 0 ? [...items, ...added] : [...items.slice(0, at + 1), ...added, ...items.slice(at + 1)];
}

/** The practice block's three labels, in order (R-51). */
export const PRACTICE_BLOCK_LABELS = ['Incorporation', 'Compliances', 'Registrations'] as const;

/** Registrations group: Overview plus the two number lookups, for staff roles. */
function registrationsGroup(registrationsPath: string, toolsBase: string): NavGroupDef {
  return {
    id: `registrations:${registrationsPath}`,
    label: 'Registrations',
    icon: BadgeCheck,
    iconTone: TONE.work,
    items: [
      { to: registrationsPath, label: 'Overview', icon: BadgeCheck, iconTone: TONE.work },
      { to: `${toolsBase}/gst-lookup`, label: 'GST Lookup', icon: Fingerprint, iconTone: TONE.work },
      { to: `${toolsBase}/lookup`, label: 'MCA Lookup', icon: IdCard, iconTone: TONE.work },
    ],
  };
}

/**
 * R-51 (D-29): the practice block every practice role shares, in the client's order:
 * Incorporation (Landmark), Compliances (Obligations, Calendar, Filings), Registrations
 * (BadgeCheck). `base` is the shell's own segment; Compliances keeps the shell's existing
 * compliance routes (`compliancesBasePath`). The super admin's block links to the Practice
 * pages instead: Obligations opens Practice · Compliances (`/app/super/practice/calendar` only
 * redirects there, so Calendar is left out), then Filings.
 */
function practiceBlock(role: Role, base: string): NavEntry[] {
  if (role === 'super_admin') {
    const practice = '/app/super/practice';
    return [
      incorporationGroup(practice),
      compliancesGroup(practice, [
        { ...complianceLeaves(practice)[0], to: `${practice}/compliances` },
        { ...complianceLeaves(practice)[2], to: `${practice}/filings` },
      ]),
      registrationsGroup(`${practice}/registrations`, '/app/admin/tools'),
    ];
  }
  return [
    role === 'client'
      ? { to: `${base}/incorporation`, label: 'Incorporation', icon: Landmark, iconTone: TONE.work }
      : incorporationGroup(base),
    compliancesGroup(compliancesBasePath(role, base)),
    role === 'client'
      ? { to: `${base}/registrations`, label: 'Registrations', icon: BadgeCheck, iconTone: TONE.work }
      : registrationsGroup(`${base}/registrations`, `${base}/tools`),
  ];
}


/**
 * R-51 sits three labels in the practice block, so Labour registers is its own row directly
 * after it rather than a fourth label inside it, with Payroll next (the registers also open as
 * a tab inside Payroll). Every role that does practice work gets both, clients included: their
 * pages are read-only, which the pages enforce.
 */
/** Annual cost budgets (docs/specs/budget/PLAN.md), one per client and year. */
function budgetsItem(base: string): NavItem {
  return { to: `${base}/budgets`, label: 'Budgets', icon: Calculator, iconTone: TONE.work };
}

/** The monthly MIS (docs/specs/mis/PLAN.md): one client's P&L, service lines and salary split. */
function misItem(base: string): NavItem {
  return { to: `${base}/mis`, label: 'MIS', icon: PieChart, iconTone: TONE.analytics };
}

function labourRegistersItem(base: string): NavItem {
  return { to: `${base}/labour-registers`, label: 'Labour registers', icon: ScrollText, iconTone: TONE.work };
}

/** The Payroll page (salary updates, payroll summary, and the labour registers as a tab). */
function payrollItem(base: string): NavItem {
  return { to: `${base}/payroll`, label: 'Payroll', icon: Wallet, iconTone: TONE.work };
}

/**
 * Receivables (docs/specs/receivables/PLAN.md) lives outside /app at /receivables/manager, with its
 * own header; this row only opens it. Managers and project leads see it: a sheet has one manager,
 * and a lead can be added to a sheet as an extra editor (`receivable_sheet_editors`).
 */
/** Client request lists (docs/specs/automation/IDEAS-PLAN.md, feature A): what each client still owes. */
function requestsItem(base: string): NavItem {
  return { to: `${base}/requests`, label: 'Requests', icon: ClipboardList, iconTone: TONE.queue };
}

function receivablesItem(): NavItem {
  return { to: '/receivables/manager', label: 'Receivables', icon: IndianRupee, iconTone: TONE.work };
}

/* Sidebars in priority order (K-15, rule R-32): daily work, the practice block (R-51), dated
   work, messages, documents, then reports and settings below the break. */
const firmAdminItems: NavEntry[] = [
  { to: '/app/admin/dashboard', label: 'Today', icon: LayoutDashboard, iconTone: TONE.home },
  { to: '/app/admin/projects', label: 'Projects', icon: Briefcase, iconTone: TONE.work },
  { to: '/app/admin/approvals', label: 'Approvals', icon: ClipboardCheck, iconTone: TONE.queue },
  requestsItem('/app/admin'),
  { to: '/app/admin/people', label: 'People', icon: Users, iconTone: TONE.people },
  { to: '/app/admin/managers', label: 'Managers', icon: UserSquare2, iconTone: TONE.people },
  ...practiceBlock('admin', '/app/admin'),
  labourRegistersItem('/app/admin'),
  payrollItem('/app/admin'),
  budgetsItem('/app/admin'),
  misItem('/app/admin'),
  updatesGroup('/app/admin'),
  { to: '/app/admin/mail', label: 'Email', icon: Mail, iconTone: TONE.work },
  docsGroup('/app/admin'),
  NAV_TOOLS_BREAK,
  { to: '/app/admin/analytics', label: 'Analytics', icon: BarChart3, iconTone: TONE.analytics },
  { to: '/app/admin/ask-vcfo/sources', label: 'Ask VCFO sources', icon: BookMarked, iconTone: TONE.knowledge },
  { to: '/app/admin/audit-log', label: 'Audit', icon: HistoryIcon, iconTone: TONE.audit },
  { to: '/app/admin/firm-settings', label: 'Firm settings', icon: Settings, iconTone: TONE.audit },
];

/* The client normally gets the client portal shell (`client-portal/Sidebar.tsx`); this list is
   the staff-shell fallback and keeps the same practice block order. */
const clientItems: NavEntry[] = [
  { to: '/app/client/overview', label: 'Home', icon: LayoutDashboard, iconTone: TONE.home },
  ...practiceBlock('client', '/app/client'),
  labourRegistersItem('/app/client'),
  payrollItem('/app/client'),
  budgetsItem('/app/client'),
  updatesGroup('/app/client'),
  requestsItem('/app/client'),
  { to: '/app/client/documents', label: 'Documents', icon: FolderClosed, iconTone: TONE.files },
  { to: '/app/client/library', label: 'Library', icon: BookMarked, iconTone: TONE.knowledge },
  { to: '/app/client/audit', label: 'Audit', icon: HistoryIcon, iconTone: TONE.audit },
  { to: '/app/client/team', label: 'Team', icon: Users, iconTone: TONE.people },
];

/* Super admin, in the prototype's order (K-45, R-51): Overview, Risks, Clients, the practice
   block, Team, Growth, Reports, then the firm-scope entries the super admin already had. */
const superAdminItems: NavEntry[] = [
  { to: '/app/super/dashboard', label: 'Overview', icon: LayoutDashboard, iconTone: TONE.home },
  { to: '/app/super/risks', label: 'Risks', icon: TriangleAlert, iconTone: TONE.queue },
  requestsItem('/app/super'),
  { to: '/app/super/projects', label: 'Clients', icon: Building2, iconTone: TONE.work },
  ...practiceBlock('super_admin', '/app/super'),
  labourRegistersItem('/app/super/practice'),
  payrollItem('/app/super/practice'),
  budgetsItem('/app/super/practice'),
  misItem('/app/super/practice'),
  { to: '/app/super/team', label: 'Team', icon: Users, iconTone: TONE.people },
  { to: '/app/super/growth', label: 'Growth', icon: TrendingUp, iconTone: TONE.analytics },
  { to: '/app/super/reports', label: 'Reports', icon: FileText, iconTone: TONE.analytics },
  { to: '/app/super/vault', label: 'Documents', icon: FolderOpen, iconTone: TONE.files },
  updatesGroup('/app/super'),
  NAV_TOOLS_BREAK,
  { to: '/app/admin/dashboard', label: 'Firm', icon: Building2, iconTone: TONE.work },
  { to: '/app/admin/people', label: 'People', icon: Users, iconTone: TONE.people },
  { to: '/app/admin/mail', label: 'Email', icon: Mail, iconTone: TONE.work },
  { to: '/app/admin/audit-log', label: 'Firm log', icon: HistoryIcon, iconTone: TONE.audit },
  { to: '/app/client/overview', label: 'Portal', icon: Inbox, iconTone: TONE.home },
  { to: '/app/client/audit', label: 'Client log', icon: ScrollText, iconTone: TONE.audit },
  { to: '/app/super/settings', label: 'Firm settings', icon: Settings, iconTone: TONE.audit },
  { to: '/app/dev/overview', label: 'Developer console', icon: Plug, iconTone: TONE.work },
];

/* Developer console (G-01), in the prototype's order. The super admin reaches it from a
   "Developer console" link; a developer sees only these items. No practice block (R-51). */
export const developerItems: NavEntry[] = [
  { to: '/app/dev/overview', label: 'Overview', icon: LayoutDashboard, iconTone: TONE.home },
  { to: '/app/dev/connections', label: 'Connections', icon: Plug, iconTone: TONE.work },
  { to: '/app/dev/jobs', label: 'Jobs', icon: Clock, iconTone: TONE.work },
  { to: '/app/dev/logs', label: 'Logs', icon: TextIcon, iconTone: TONE.work },
  { to: '/app/dev/messages', label: 'Messages', icon: Mail, iconTone: TONE.work },
  { to: '/app/dev/deploys', label: 'Deploys', icon: ShieldCheck, iconTone: TONE.work },
  { to: '/app/dev/access', label: 'Access', icon: Lock, iconTone: TONE.people },
  { to: '/app/dev/data', label: 'Data and costs', icon: Database, iconTone: TONE.analytics },
  { to: '/app/dev/audit', label: 'Audit', icon: HistoryIcon, iconTone: TONE.audit },
];

function managerItems(staffBase: string): NavEntry[] {
  return [
    { to: `${staffBase}/dashboard`, label: 'Today', icon: LayoutDashboard, iconTone: TONE.home },
    { to: `${staffBase}/work`, label: 'Work', icon: ListChecks, iconTone: TONE.work },
    { to: `${staffBase}/projects`, label: 'Projects', icon: Briefcase, iconTone: TONE.work },
    { to: `${staffBase}/approvals`, label: 'Approvals', icon: ClipboardCheck, iconTone: TONE.queue },
    requestsItem(staffBase),
    { to: `${staffBase}/people`, label: 'People', icon: Users, iconTone: TONE.people },
    { to: `${staffBase}/team`, label: 'Project leads', icon: UserSquare2, iconTone: TONE.people },
    ...practiceBlock('manager', staffBase),
    labourRegistersItem(staffBase),
    payrollItem(staffBase),
    budgetsItem(staffBase),
    misItem(staffBase),
    receivablesItem(),
    updatesGroup(staffBase),
    { to: `${staffBase}/mail`, label: 'Email', icon: Mail, iconTone: TONE.work },
    docsGroup(staffBase),
    NAV_TOOLS_BREAK,
    { to: `${staffBase}/analytics`, label: 'Analytics', icon: BarChart3, iconTone: TONE.analytics },
    { to: `${staffBase}/audit-log`, label: 'Audit', icon: HistoryIcon, iconTone: TONE.audit },
  ];
}

/** Intern clients list — keep equal to `INTERN_CLIENTS_HREF` in InternClientsNav. */
const INTERN_CLIENTS = '/app/lead/clients';

/* R-51: the lead always sees Compliances; with no incorporated client the pages show
   "No incorporated clients yet" instead of sending the lead to Today. The Calendar is the
   exception: it still opens on the full statutory calendar (12 Nov 2026). */
const internItems: NavEntry[] = [
  { to: '/app/lead/today', label: 'Today', icon: LayoutDashboard, iconTone: TONE.home },
  { to: '/app/lead/tasks', label: 'Work', icon: ListChecks, iconTone: TONE.work },
  requestsItem('/app/lead'),
  { to: INTERN_CLIENTS, label: 'Clients', icon: Building2, iconTone: TONE.people },
  ...practiceBlock('intern', '/app/lead'),
  labourRegistersItem('/app/lead'),
  payrollItem('/app/lead'),
  budgetsItem('/app/lead'),
  misItem('/app/lead'),
  receivablesItem(),
  updatesGroup('/app/lead'),
  { to: '/app/lead/mail', label: 'Email', icon: Mail, iconTone: TONE.work },
  docsGroup('/app/lead', Archive),
  NAV_TOOLS_BREAK,
  { to: '/app/lead/analytics', label: 'Analytics', icon: BarChart3, iconTone: TONE.analytics },
  { to: '/app/lead/audit-log', label: 'Audit', icon: HistoryIcon, iconTone: TONE.audit },
];

/**
 * The sidebar entries for a role. `staffBase` is the shell's own segment (the manager's
 * shell); `inDevConsole` is true while the super admin is inside `/app/dev`.
 */
export function sidebarItemsFor(role: Role, staffBase: string, inDevConsole = false): NavEntry[] {
  if (inDevConsole) return developerItems;
  switch (role) {
    case 'super_admin':
      return superAdminItems;
    case 'admin':
      return firmAdminItems;
    case 'manager':
      return managerItems(staffBase);
    case 'intern':
      return internItems;
    case 'developer':
      return developerItems;
    case 'partner':
      // A client partner never gets the /app shell (the proxy keeps them on /receivables).
      return [];
    default:
      return clientItems;
  }
}
