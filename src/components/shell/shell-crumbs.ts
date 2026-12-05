import { internOverviewPhases } from '@/lib/intern/intern-overview-progress';
import { stepSlugForItemId } from '@/lib/slug';
import { isShellHomePath, normalizeShellPathname, shellRoleHomePath } from '@/components/shell/shell-back';
import { resolveChecklistItemFromStepParam, slugifyCompanyName } from '@/lib/slug';
import {
  internOverviewPhaseForItem,
  internRegistrationHeadingGroups,
} from '@/lib/intern/intern-overview-progress';
import type { ChecklistItem } from '@/data/checklist';

/** Section chip in the top-bar location trail. */
export type ShellCrumbIcon =
  | 'users'
  | 'folder'
  | 'megaphone'
  | 'bell'
  | 'layout'
  | 'briefcase'
  | 'inbox'
  | 'mail'
  | 'calendar'
  | 'book'
  | 'chart'
  | 'clipboard'
  | 'history'
  | 'settings'
  | 'home';

export type ShellCrumbSegment = {
  label: string;
  /** Real route; null on the current leaf (aria-current). */
  href: string | null;
  /** Engagement/project slug or id — resolve to companyName in the shell. */
  engagementKey?: string;
};

export type ShellCrumb = {
  icon: ShellCrumbIcon;
  segments: ShellCrumbSegment[];
};

const PAGE_LABEL: Record<string, string> = {
  today: 'Today',
  tasks: 'Work',
  clients: 'Clients',
  vault: 'Vault',
  'knowledge-bank': 'Knowledge bank',
  announcements: 'Announcements',
  watch: 'Official updates',
  'assist-runs': 'Agent runs',
  'agent-results': 'Agent results',
  'agent-settings': 'Agent settings',
  notifications: 'Notifications',
  mail: 'Email',
  compliances: 'Compliances',
  calendar: 'Calendar',
  filings: 'Filings',
  analytics: 'Analytics',
  'audit-log': 'Audit',
  audit: 'Activity audit',
  dashboard: 'Home',
  overview: 'Home',
  projects: 'Projects',
  people: 'People',
  approvals: 'Approvals',
  team: 'Team',
  inbox: 'Inbox',
  incorporation: 'Incorporation',
  'labour-registers': 'Labour registers',
  budgets: 'Budgets',
  mis: 'MIS',
  receivables: 'Receivables',
  documents: 'Documents',
  settings: 'Profile',
  engagements: 'Clients',
  'board-resolution': 'Board resolution',
  library: 'Library',
  'ask-vcfo': 'Ask VCFO',
  ask: 'Ask VCFO',
  learn: 'Library',
  'gst-lookup': 'GST Lookup',
  lookup: 'MCA Lookup',
};

const PAGE_ICON: Record<string, ShellCrumbIcon> = {
  today: 'layout',
  dashboard: 'layout',
  overview: 'layout',
  tasks: 'briefcase',
  clients: 'users',
  engagements: 'users',
  people: 'users',
  team: 'users',
  vault: 'folder',
  documents: 'folder',
  'knowledge-bank': 'book',
  announcements: 'megaphone',
  watch: 'megaphone',
  notifications: 'bell',
  mail: 'mail',
  inbox: 'inbox',
  projects: 'briefcase',
  compliances: 'calendar',
  analytics: 'chart',
  approvals: 'clipboard',
  'audit-log': 'history',
  audit: 'history',
  settings: 'settings',
  incorporation: 'briefcase',
  library: 'book',
  'ask-vcfo': 'book',
  ask: 'book',
  learn: 'book',
};

function titleCase(segment: string): string {
  return segment
    .split('-')
    .map((part) => (part ? part[0].toUpperCase() + part.slice(1) : part))
    .join(' ');
}

function pageLabel(segment: string | undefined): string {
  if (!segment) return 'Home';
  return PAGE_LABEL[segment] ?? titleCase(segment);
}

function pageIcon(segment: string | undefined, group: string | null): ShellCrumbIcon {
  if (group === 'Docs') return 'folder';
  if (group === 'Updates') {
    return segment === 'notifications' ? 'bell' : 'megaphone';
  }
  if (group === 'Clients' || segment === 'engagements') return 'users';
  if (group === 'Projects' || segment === 'projects') return 'briefcase';
  if (!segment) return 'home';
  return PAGE_ICON[segment] ?? 'layout';
}

function roleBase(parts: string[]): string {
  if (parts[0] === 'app' && parts[1]) return `/app/${parts[1]}`;
  return '/app';
}

/** Parent group for Docs / Updates / Compliances sidebar disclosures. */
export function shellCrumbParent(segment: string | undefined): string | null {
  if (segment === 'vault' || segment === 'knowledge-bank') return 'Docs';
  if (segment === 'announcements' || segment === 'notifications' || segment === 'watch') return 'Updates';
  if (segment === 'compliances') return 'Compliances';
  if (segment === 'engagements') return 'Clients';
  return null;
}

export type ShellCrumbEngagement = {
  id: string;
  slug?: string | null;
  companyName: string;
};

function resolveEngagementLabel(
  key: string | undefined,
  fallback: string,
  engagements: ReadonlyArray<ShellCrumbEngagement>,
): string {
  const normalized = key?.trim().toLowerCase();
  if (!normalized) return fallback;
  const match = engagements.find(
    (row) =>
      row.slug?.toLowerCase() === normalized ||
      row.id.toLowerCase() === normalized ||
      slugifyCompanyName(row.companyName) === normalized,
  );
  return match?.companyName ?? fallback;
}

export function resolveShellCrumbSegments(
  crumb: ShellCrumb,
  engagements: ReadonlyArray<ShellCrumbEngagement>,
): ShellCrumbSegment[] {
  return crumb.segments.map((seg) => ({
    ...seg,
    label: resolveEngagementLabel(seg.engagementKey, seg.label, engagements),
  }));
}

export function resolveShellCrumbCurrent(
  crumb: ShellCrumb,
  engagements: ReadonlyArray<ShellCrumbEngagement>,
): string {
  const segments = resolveShellCrumbSegments(crumb, engagements);
  return segments[segments.length - 1]?.label ?? 'Home';
}

/** Compare crumb / page titles without case or spacing noise. */
export function normalizeShellTrailLabel(label: string): string {
  return label.trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * True when an in-page title only restates the top-bar leaf.
 * Those titles stay in the trail (and document title); they should not be a giant H1.
 */
export function pageTitleRepeatsTrail(
  title: string,
  pathname: string,
  engagements: ReadonlyArray<ShellCrumbEngagement> = [],
): boolean {
  const leaf = resolveShellCrumbCurrent(shellBreadcrumb(pathname), engagements);
  return normalizeShellTrailLabel(title) === normalizeShellTrailLabel(leaf);
}

function markLeaf(segments: ShellCrumbSegment[]): ShellCrumbSegment[] {
  if (segments.length === 0) return segments;
  return segments.map((seg, index) =>
    index === segments.length - 1 ? { ...seg, href: null } : seg,
  );
}

/** What the role's first sidebar row is called: staff work from Today, the client from Home. */
function homeLabel(parts: string[]): string {
  if (parts[1] === 'client') return 'Home';
  if (parts[1] === 'super' || parts[1] === 'dev') return 'Overview';
  return 'Today';
}

/** A raw id in a path (a uuid or a registration key), which never reads as a page name. */
const RAW_ID = /^[0-9a-f]{8}-|~/i;

/** The short crumb of the prototype: the page and its parents, never a leading Home. */
function trail(icon: ShellCrumbIcon, rest: ShellCrumbSegment[]): ShellCrumb {
  return { icon, segments: markLeaf(rest) };
}

function listForEntityPage(
  parts: string[],
  page: string,
): { label: string; href: string } {
  const base = roleBase(parts);
  if (parts[1] === 'lead' && page === 'engagements') {
    return { label: 'Clients', href: `${base}/clients` };
  }
  if (page === 'engagements' || page === 'projects') {
    return { label: 'Projects', href: `${base}/projects` };
  }
  return { label: pageLabel(page), href: `${base}/${page}` };
}

/** The SPICe+ part (phase) a step belongs to, for its breadcrumb (NV-03). */
function stepPartCrumb(itemId: string): { label: string; phaseNo: number; firstStepId: string } | null {
  const phases = internOverviewPhases();
  const index = phases.findIndex((p) => p.items.some((i) => i.id === itemId));
  const phase = phases[index];
  if (!phase || !phase.items[0]) return null;
  return { label: phase.title, phaseNo: index + 1, firstStepId: phase.items[0].id };
}

export function shellBreadcrumb(pathname: string): ShellCrumb {
  const path = normalizeShellPathname(pathname);
  const parts = path.split('/').filter(Boolean);
  const page = parts[2];
  const nested = parts[3];
  const base = roleBase(parts);

  if (isShellHomePath(path)) {
    return { icon: 'home', segments: [{ label: homeLabel(parts), href: null }] };
  }

  if ((page === 'engagements' || page === 'projects') && nested) {
    const internRoute = parts[1] === 'lead';
    const list = listForEntityPage(parts, page);
    // The prototype's short crumb: the sidebar row, with the page where it has no row of its own.
    const after = parts[4];
    const segs: ShellCrumbSegment[] = [{ label: list.label, href: list.href }];
    if (nested === 'new') {
      segs.push({ label: 'New project', href: null });
      return trail('briefcase', segs);
    }
    // NV-03: every segment but the last is a link: the list, the client, the SPICe+ part, the page.
    const projectHref = `${base}/${page}/${nested}`;
    segs.push({ label: titleCase(nested.replace(/-/g, ' ')), href: projectHref, engagementKey: nested });
    if (after === 'documents') segs.push({ label: 'Incorporation Documents', href: null });
    else if (after === 'board-resolution') segs.push({ label: 'Board resolution', href: null });
    else if (after === 'step' && parts[5]) {
      const item = resolveChecklistItemFromStepParam(parts[5]);
      const part = item ? stepPartCrumb(item.id) : null;
      if (part) segs.push({ label: part.label, href: `${projectHref}/step/${stepSlugForItemId(part.firstStepId)}` });
      segs.push({ label: item?.title ?? titleCase(parts[5].replace(/-/g, ' ')), href: null });
    }
    return trail(internRoute || page === 'engagements' ? 'users' : 'briefcase', segs);
  }

  // The live portal tab (a session id, never shown): it belongs under Assist runs.
  if (page === 'live-portal') {
    return trail('briefcase', [
      { label: 'Assist runs', href: `${base}/assist-runs` },
      { label: 'Live portal', href: null },
    ]);
  }

  if (nested && page === 'people') {
    return trail('users', [
      { label: 'People', href: `${base}/people` },
      { label: titleCase(nested), href: null },
    ]);
  }

  // Library item / topic reader: the leaf is the page itself, not a raw id or slug.
  if (parts[1] === 'client' && (page === 'library' || page === 'learn') && parts[3]) {
    return trail('book', [
      { label: 'Library', href: '/app/client/library' },
      { label: page === 'learn' ? 'Explanation' : 'Saved explanation', href: null },
    ]);
  }

  if (parts[1] === 'client' && page === 'incorporation' && parts[3] === 'step') {
    // NV-03: Incorporation › SPICe+ part › step; the part opens its phase page.
    const item = parts[4] ? resolveChecklistItemFromStepParam(parts[4]) : null;
    const part = item ? stepPartCrumb(item.id) : null;
    return trail('briefcase', [
      { label: 'Incorporation', href: '/app/client/incorporation' },
      ...(part ? [{ label: part.label, href: `/app/client/incorporation/phase/${part.phaseNo}` }] : []),
      { label: item?.title ?? 'Step', href: null },
    ]);
  }

  if (parts[1] === 'client' && page === 'incorporation' && parts[3] === 'phase') {
    // NV-03: `/incorporation/phase` has no page of its own, so the trail is Incorporation › the
    // SPICe+ part, never a "Phase" crumb that links nowhere.
    const phase = internOverviewPhases()[Number(parts[4]) - 1];
    return trail('briefcase', [
      { label: 'Incorporation', href: '/app/client/incorporation' },
      { label: phase?.title ?? 'Phase', href: null },
    ]);
  }

  if (parts[1] === 'client' && page === 'board-resolution') {
    return trail('briefcase', [
      { label: 'Incorporation', href: '/app/client/incorporation' },
      { label: 'Board resolution', href: null },
    ]);
  }

  const group = shellCrumbParent(page);
  if (group === 'Docs') {
    return trail(pageIcon(page, group), [
      { label: 'Docs', href: `${base}/vault` },
      { label: pageLabel(page), href: `${base}/${page}` },
    ]);
  }
  if (group === 'Updates') {
    return trail(pageIcon(page, group), [
      { label: 'Updates', href: `${base}/announcements` },
      { label: pageLabel(page), href: `${base}/${page}` },
    ]);
  }
  // Compliances is a nested group: `{base}/compliances/{calendar|filings}`.
  // The parent links to its landing child (the calendar), as Docs → Vault does.
  if (group === 'Compliances') {
    // The calendar is a sidebar entry of its own ("Compliance calendar"), so it gets one crumb.
    if ((nested ?? 'calendar') === 'calendar') {
      return trail('calendar', [{ label: 'Compliance calendar', href: `${base}/compliances/calendar` }]);
    }
    return trail('calendar', [
      { label: 'Compliances', href: `${base}/compliances/calendar` },
      { label: pageLabel(nested ?? 'calendar'), href: `${base}/compliances/${nested ?? 'calendar'}` },
    ]);
  }

  if (page === 'tools' && nested) {
    return trail(pageIcon(nested, null), [
      { label: pageLabel(nested), href: null },
    ]);
  }

  if (nested) {
    const rest: ShellCrumbSegment[] = [
      { label: pageLabel(page), href: `${base}/${page}` },
    ];
    for (let i = 3; i < parts.length; i += 1) {
      if (RAW_ID.test(decodeURIComponent(parts[i]!))) continue;
      const href = i === parts.length - 1 ? null : `/${parts.slice(0, i + 1).join('/')}`;
      rest.push({ label: pageLabel(parts[i]), href });
    }
    return trail(pageIcon(page, group), rest);
  }

  // The super admin's project list is called Clients (K-45).
  const label = parts[1] === 'super' && page === 'projects' ? 'Clients' : pageLabel(page);
  return trail(pageIcon(page, group), [{ label, href: `${base}/${page}` }]);
}
