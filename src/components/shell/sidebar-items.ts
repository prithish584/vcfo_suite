import { createElement, type ComponentType } from 'react';
import {
  Archive,
  PieChart,
  BadgeCheck,
  BarChart3,
  ListChecks,
  BookMarked,
  Bot,
  Briefcase,
  Building2,
  CalendarCheck,
  ClipboardCheck,
  ClipboardList,
  Clock,
  Columns3,
  Database,
  FileText,
  FolderClosed,
  FolderInput,
  FolderOpen,
  History as HistoryIcon,
  IndianRupee,
  Inbox,
  Landmark,
  LayoutDashboard,
  Lock,
  Mail,
  Plug,
  ScrollText,
  Calculator,
  Settings,
  ShieldCheck,
  Text as TextIcon,
  TrendingUp,
  TriangleAlert,
  Users,
} from 'lucide-react';
import type { Role } from '@/lib/auth';
import { ASSIST_LEAD_IDS, type AssistAgentId } from '@/lib/assist-agents/catalog';
import { leadTitle } from '@/lib/assist-agents/leads';
import { AgentsAvatar, LeadAvatar, VcfoAvatar } from '@/components/agents/agent-faces';
import { complianceLeaves, compliancesBasePath, serviceLineLeaves } from '@/components/shell/compliance-nav';
import { TONE } from '@/components/shell/nav-tones';
import type { SidebarNavLeaf } from '@/components/shell/SidebarNavGroup';
import { moduleForAppPath } from '@/lib/access/paths';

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

/** One Documents item; its page has the tabs Vault and Knowledge bank (`DocumentsTabs`). */
function documentsItem(base: string, icon: NavIcon = FolderOpen): NavItem {
  return { to: `${base}/vault`, label: 'Documents', icon, iconTone: TONE.files };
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

/** A lead's tiny avatar as a sidebar icon (16 px open, 18 px on the rail; the size comes from the class). */
const leadIcons = new Map<AssistAgentId, NavIcon>();
export function leadNavIcon(lead: AssistAgentId): NavIcon {
  let icon = leadIcons.get(lead);
  if (!icon) {
    const LeadNavIcon: NavIcon = ({ className }) => createElement(LeadAvatar, { lead, className });
    LeadNavIcon.displayName = `LeadNavIcon(${lead})`;
    icon = LeadNavIcon;
    leadIcons.set(lead, icon);
  }
  return icon;
}
const VcfoNavIcon: NavIcon = ({ className }) => createElement(VcfoAvatar, { className });
const AgentsNavIcon: NavIcon = ({ className }) => createElement(AgentsAvatar, { className });

/** The group id prefix `RoleSidebar` draws with `SidebarAgentsGroup`. */
export const AGENTS_GROUP_PREFIX = 'agents:';

/**
 * The Agents group (owner plan, 5 Dec 2026): VCFO (opens the Ask VCFO chat) and the eight leads,
 * each with its own tiny avatar. A lead opens `/agents?lead=<id>`; its workers show on hover.
 * Workers are never listed in the sidebar (there are about sixty).
 */
export function agentsGroup(base: string, askHref: string): NavGroupDef {
  return {
    id: `${AGENTS_GROUP_PREFIX}${base}`,
    label: 'Agents',
    icon: AgentsNavIcon,
    iconTone: TONE.work,
    items: [
      { to: askHref, label: 'VCFO', icon: VcfoNavIcon },
      ...ASSIST_LEAD_IDS.map((lead) => ({ to: `${base}/agents?lead=${lead}`, label: leadTitle(lead), icon: leadNavIcon(lead) })),
    ],
    activeAlso: /^\/app\/(?:super|admin|manager)\/agents(?:\/|$)/,
  };
}

/**
 * Card agents (docs/specs/vcfo-assist-agents/PLAN.md, docs/specs/live-portal-browser/MASTER-PLAN.md):
 * the super admin, the admin and the manager get the Agents group at the top of the tools cluster
 * (it replaced "Agent runs" and "Agent results", 5 Dec 2026; `/assist-runs` stays for run links). A
 * project lead keeps "Agent runs". Clients, partners and the developer console never get either.
 * Applied by `RoleSidebar` on top of `sidebarItemsFor`, so the base lists (and their tests) stay as
 * they are.
 */
export function withAssistRuns(items: NavEntry[], role: Role, staffBase: string, inDevConsole = false): NavEntry[] {
  if (inDevConsole) return items;
  const base =
    role === 'super_admin' ? '/app/super' : role === 'admin' ? '/app/admin' : role === 'intern' ? '/app/lead' : role === 'manager' ? staffBase : null;
  if (!base) return items;
  const at = items.findIndex((entry) => isNavSectionBreak(entry) && entry.id === NAV_TOOLS_BREAK.id);
  const askHref = role === 'super_admin' ? '/app/super/ask' : `${base}/ask`;
  const added: NavEntry[] = role === 'intern' ? [{ to: `${base}/assist-runs`, label: 'Agent runs', icon: Bot, iconTone: TONE.work }] : [agentsGroup(base, askHref)];
  return at < 0 ? [...items, ...added] : [...items.slice(0, at + 1), ...added, ...items.slice(at + 1)];
}

/** The practice block's labels, in order (owner taste pass, 4 Dec 2026). */
export const PRACTICE_BLOCK_LABELS = ['Compliances', 'Compliance calendar', 'Registrations'] as const;

/**
 * The staff practice block (owner taste pass, 4 Dec 2026; service lines added Dec 2026): a
 * Compliances group with one entry per service line, one Compliance calendar entry and one
 * Registrations entry. Incorporation, Obligations and Filings live inside each client record, so
 * the sidebar no longer repeats them; their routes stay alive for deep links. The super admin
 * jumps to the firm calendar (`compliancesBasePath`) and its own Practice registrations page.
 * Clients keep their own portal order: Incorporation, Compliances, Registrations.
 */
function practiceBlock(role: Role, base: string): NavEntry[] {
  if (role === 'client') {
    return [
      { to: `${base}/incorporation`, label: 'Incorporation', icon: Landmark, iconTone: TONE.work },
      compliancesGroup(compliancesBasePath(role, base)),
      { to: `${base}/registrations`, label: 'Registrations', icon: BadgeCheck, iconTone: TONE.work },
    ];
  }
  const registrations = role === 'super_admin' ? '/app/super/practice/registrations' : `${base}/registrations`;
  const compliancesRoot = compliancesBasePath(role, base);
  return [
    // CEO request (Dec 2026): Compliances opens the firm's service lines, each with its own compliances.
    compliancesGroup(compliancesRoot, serviceLineLeaves(compliancesRoot)),
    { to: `${compliancesRoot}/compliances/calendar`, label: 'Compliance calendar', icon: CalendarCheck, iconTone: TONE.calendar },
    { to: registrations, label: 'Registrations', icon: BadgeCheck, iconTone: TONE.work },
  ];
}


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

/**
 * Receivables (docs/specs/receivables/PLAN.md) opens inside the staff shell at `<base>/receivables`
 * (owner taste pass; `/receivables/manager` redirects there). Managers and project leads see it: a sheet has one manager,
 * and a lead can be added to a sheet as an extra editor (`receivable_sheet_editors`).
 */
/** Client request lists (docs/specs/automation/IDEAS-PLAN.md, feature A): what each client still owes. */
function requestsItem(base: string): NavItem {
  return { to: `${base}/requests`, label: 'Requests', icon: ClipboardList, iconTone: TONE.queue };
}

/**
 * The onboarding register (client onboarding M5): every SharePoint client folder next to its
 * project. Firm admins and managers open it; admins also create projects there from a CSV.
 */
function onboardingItem(base: string): NavItem {
  return { to: `${base}/onboarding`, label: 'Onboarding', icon: FolderInput, iconTone: TONE.work };
}

function receivablesItem(base: string): NavItem {
  return { to: `${base}/receivables`, label: 'Receivables', icon: IndianRupee, iconTone: TONE.work };
}

/* Sidebars in priority order (K-15, rule R-32): daily work, the practice block (R-51), dated
   work, messages, documents, then reports and settings below the break. */
const firmAdminItems: NavEntry[] = [
  { to: '/app/admin/dashboard', label: 'Today', icon: LayoutDashboard, iconTone: TONE.home },
  { to: '/app/admin/projects', label: 'Projects', icon: Briefcase, iconTone: TONE.work },
  onboardingItem('/app/admin'),
  { to: '/app/admin/approvals', label: 'Approvals', icon: ClipboardCheck, iconTone: TONE.queue },
  requestsItem('/app/admin'),
  { to: '/app/admin/people', label: 'People', icon: Users, iconTone: TONE.people },
  ...practiceBlock('admin', '/app/admin'),
  labourRegistersItem('/app/admin'),
  budgetsItem('/app/admin'),
  misItem('/app/admin'),
  { to: '/app/admin/mail', label: 'Email', icon: Mail, iconTone: TONE.work },
  documentsItem('/app/admin'),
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
  budgetsItem('/app/client'),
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
  onboardingItem('/app/super'),
  ...practiceBlock('super_admin', '/app/super'),
  labourRegistersItem('/app/super/practice'),
  budgetsItem('/app/super/practice'),
  misItem('/app/super/practice'),
  { to: '/app/super/team', label: 'Team', icon: Users, iconTone: TONE.people },
  { to: '/app/super/growth', label: 'Growth', icon: TrendingUp, iconTone: TONE.analytics },
  { to: '/app/super/reports', label: 'Reports', icon: FileText, iconTone: TONE.analytics },
  documentsItem('/app/super'),
  NAV_TOOLS_BREAK,
  { to: '/app/admin/dashboard', label: 'Firm', icon: Building2, iconTone: TONE.work },
  { to: '/app/admin/people', label: 'People', icon: Users, iconTone: TONE.people },
  { to: '/app/admin/mail', label: 'Email', icon: Mail, iconTone: TONE.work },
  { to: '/app/admin/audit-log', label: 'Audit', icon: HistoryIcon, iconTone: TONE.audit },
  { to: '/app/client/overview', label: 'Portal', icon: Inbox, iconTone: TONE.home },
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
    onboardingItem(staffBase),
    { to: `${staffBase}/approvals`, label: 'Approvals', icon: ClipboardCheck, iconTone: TONE.queue },
    requestsItem(staffBase),
    { to: `${staffBase}/people`, label: 'People', icon: Users, iconTone: TONE.people },
    ...practiceBlock('manager', staffBase),
    labourRegistersItem(staffBase),
    budgetsItem(staffBase),
    misItem(staffBase),
    receivablesItem(staffBase),
      { to: `${staffBase}/mail`, label: 'Email', icon: Mail, iconTone: TONE.work },
    documentsItem(staffBase),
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
  budgetsItem('/app/lead'),
  misItem('/app/lead'),
  receivablesItem('/app/lead'),
  { to: '/app/lead/mail', label: 'Email', icon: Mail, iconTone: TONE.work },
  documentsItem('/app/lead', Archive),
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

/**
 * Access control (docs/specs/access-control/PLAN.md): drop every entry whose page belongs to a
 * module the person cannot open, drop a group left empty, and drop a section break with nothing
 * after it. Entries that belong to no module (Today, Work, notifications) always stay.
 */
export function filterNavByAccess(items: NavEntry[], canOpen: (moduleId: string) => boolean): NavEntry[] {
  const allowed = (to: string) => {
    const mod = moduleForAppPath(to);
    return mod === null || canOpen(mod);
  };
  const kept: NavEntry[] = [];
  for (const entry of items) {
    if (isNavSectionBreak(entry)) {
      kept.push(entry);
    } else if (isNavGroup(entry)) {
      const leaves = entry.items.filter((leaf) => allowed(leaf.to));
      if (leaves.length > 0) kept.push(leaves.length === entry.items.length ? entry : { ...entry, items: leaves });
    } else if (allowed(entry.to)) {
      kept.push(entry);
    }
  }
  return kept.filter((entry, i) => !isNavSectionBreak(entry) || (i < kept.length - 1 && !isNavSectionBreak(kept[i + 1])));
}
