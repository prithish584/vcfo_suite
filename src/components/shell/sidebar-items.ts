import { createElement, type ComponentType } from 'react';
import {
  PieChart,
  BadgeCheck,
  BarChart3,
  ListChecks,
  BookMarked,
  Bot,
  Building2,
  CalendarCheck,
  ClipboardCheck,
  ClipboardList,
  Clock,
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
import { shortAppPathTarget } from '@/lib/access/app-pages';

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
  /** The access module that decides this row, when it is not the page's own module. */
  module?: string;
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

/**
 * The key a person's saved sidebar order uses for a row: a group's id, or a link's address.
 * A section break has no key (null), because it is not a row the person moves.
 */
export function navEntryKey(entry: NavEntry): string | null {
  if (isNavSectionBreak(entry)) return null;
  return isNavGroup(entry) ? entry.id : entry.to;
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

function labourRegistersItem(base: string): NavItem {
  return { to: `${base}/labour-registers`, label: 'Labour registers', icon: ScrollText, iconTone: TONE.work };
}

/** Client request lists (docs/specs/automation/IDEAS-PLAN.md, feature A): what each client still owes. */
function requestsItem(base: string): NavItem {
  return { to: `${base}/requests`, label: 'Requests', icon: ClipboardList, iconTone: TONE.queue };
}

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

/**
 * ONE MENU (docs/specs/access-control/ONE-APP.md, P4). Every staff person gets this one list, in
 * this one order, with the same names. Each row links to a short address (`/app/<page>`); the
 * row is shown with the person's own workspace address (`/app/lead/mis`, `/app/admin/mis`), and a
 * row whose page is not in their workspace is left out. The access boxes then drop the modules
 * they cannot open (`filterNavByAccess`). Rows marked `module` are checked against that module
 * instead of the page's own (the Team load view belongs to Firm health).
 *
 * Order (K-15, R-32): daily work, the practice block (R-51), money, messages and documents, then
 * reports and settings below the break, then the owner's own rows.
 */
interface MenuRow {
  /** The short address. */
  to: string;
  label: string;
  icon: NavIcon;
  iconTone?: string;
  module?: string;
  /** The Compliances group: one leaf per service line under the workspace's compliances root. */
  serviceLines?: boolean;
}

const STAFF_MENU: Array<MenuRow | NavSectionBreak> = [
  { to: '/app/home', label: 'Today', icon: LayoutDashboard, iconTone: TONE.home },
  { to: '/app/work', label: 'Work', icon: ListChecks, iconTone: TONE.work },
  { to: '/app/risks', label: 'Risks', icon: TriangleAlert, iconTone: TONE.queue },
  { to: '/app/requests', label: 'Requests', icon: ClipboardList, iconTone: TONE.queue },
  { to: '/app/clients', label: 'Clients', icon: Building2, iconTone: TONE.work },
  { to: '/app/onboarding', label: 'Onboarding', icon: FolderInput, iconTone: TONE.work },
  { to: '/app/approvals', label: 'Approvals', icon: ClipboardCheck, iconTone: TONE.queue },
  { to: '/app/people', label: 'People', icon: Users, iconTone: TONE.people },
  // CEO request (Dec 2026): Compliances opens the firm's service lines, each with its own compliances.
  { to: '/app/compliances/calendar', label: 'Compliances', icon: CalendarCheck, iconTone: TONE.calendar, serviceLines: true },
  { to: '/app/compliances/calendar', label: 'Compliance calendar', icon: CalendarCheck, iconTone: TONE.calendar },
  { to: '/app/registrations', label: 'Registrations', icon: BadgeCheck, iconTone: TONE.work },
  { to: '/app/labour-registers', label: 'Labour registers', icon: ScrollText, iconTone: TONE.work },
  // Owner request (14 Dec 2026): Form 16 / 16A shared with each deductee after a manager approves.
  { to: '/app/compliances/tds-certificates', label: 'TDS certificates', icon: FileText, iconTone: TONE.work },
  { to: '/app/budgets', label: 'Budgets', icon: Calculator, iconTone: TONE.work },
  { to: '/app/mis', label: 'MIS', icon: PieChart, iconTone: TONE.analytics },
  { to: '/app/receivables', label: 'Receivables', icon: IndianRupee, iconTone: TONE.work },
  { to: '/app/team', label: 'Team', icon: Users, iconTone: TONE.people, module: 'firm_health' },
  { to: '/app/growth', label: 'Growth', icon: TrendingUp, iconTone: TONE.analytics },
  { to: '/app/reports', label: 'Reports', icon: FileText, iconTone: TONE.analytics },
  { to: '/app/mail', label: 'Email', icon: Mail, iconTone: TONE.work },
  { to: '/app/documents', label: 'Documents', icon: FolderOpen, iconTone: TONE.files },
  NAV_TOOLS_BREAK,
  { to: '/app/analytics', label: 'Analytics', icon: BarChart3, iconTone: TONE.analytics },
  { to: '/app/ask-vcfo/sources', label: 'Ask VCFO sources', icon: BookMarked, iconTone: TONE.knowledge },
  { to: '/app/audit-log', label: 'Audit', icon: HistoryIcon, iconTone: TONE.audit },
  { to: '/app/firm-settings', label: 'Firm settings', icon: Settings, iconTone: TONE.audit },
];

/** The one menu's row names, in order (tests hold every role to this order). */
export const STAFF_MENU_ORDER: readonly string[] = STAFF_MENU.flatMap((row) => (isNavSectionBreak(row) ? [] : [row.label]));

/**
 * The owner's own rows (owner powers, ONE-APP.md): the firm admin view, the client portal as a
 * client sees it, and the developer console. Only the super admin gets them.
 */
const OWNER_ROWS: NavItem[] = [
  { to: '/app/admin/dashboard', label: 'Firm', icon: Building2, iconTone: TONE.work },
  { to: '/app/client/overview', label: 'Portal', icon: Inbox, iconTone: TONE.home },
  { to: '/app/dev/overview', label: 'Developer console', icon: Plug, iconTone: TONE.work },
];

/** The super admin's firm settings page is its own (`/app/super/settings`). */
const OWNER_FIRM_SETTINGS = '/app/super/settings';

/** The one menu for a staff role, with each row at the person's own workspace address. */
export function staffMenuFor(role: Role): NavEntry[] {
  const out: NavEntry[] = [];
  for (const row of STAFF_MENU) {
    if (isNavSectionBreak(row)) {
      out.push(row);
      continue;
    }
    const to = role === 'super_admin' && row.to === '/app/firm-settings' ? OWNER_FIRM_SETTINGS : shortAppPathTarget(row.to, role);
    if (!to) continue;
    if (row.serviceLines) {
      const root = to.replace(/\/compliances\/calendar$/, '');
      out.push(compliancesGroup(root, serviceLineLeaves(root)));
      continue;
    }
    const item: NavItem = { to, label: row.label, icon: row.icon, iconTone: row.iconTone };
    if (row.module) item.module = row.module;
    out.push(item);
  }
  return role === 'super_admin' ? [...out, ...OWNER_ROWS] : out;
}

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

/**
 * The sidebar entries for a role. `staffBase` is the shell's own segment (the manager's
 * shell); `inDevConsole` is true while the super admin is inside `/app/dev`.
 */
export function sidebarItemsFor(role: Role, staffBase: string, inDevConsole = false): NavEntry[] {
  if (inDevConsole) return developerItems;
  switch (role) {
    case 'super_admin':
    case 'admin':
    case 'manager':
    case 'intern':
      return staffMenuFor(role);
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
  const allowed = (to: string, module?: string) => {
    const mod = module ?? moduleForAppPath(to);
    return mod === null || canOpen(mod);
  };
  const kept: NavEntry[] = [];
  for (const entry of items) {
    if (isNavSectionBreak(entry)) {
      kept.push(entry);
    } else if (isNavGroup(entry)) {
      const leaves = entry.items.filter((leaf) => allowed(leaf.to));
      if (leaves.length > 0) kept.push(leaves.length === entry.items.length ? entry : { ...entry, items: leaves });
    } else if (allowed(entry.to, entry.module)) {
      kept.push(entry);
    }
  }
  return kept.filter((entry, i) => !isNavSectionBreak(entry) || (i < kept.length - 1 && !isNavSectionBreak(kept[i + 1])));
}
