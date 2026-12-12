import { getItem } from '@/data/checklist';
import { isValidDbRole } from '@/lib/auth';
import { roleAppSegment, roleHomePath } from '@/lib/auth-routes';
import { projectPathForRole, stepPathForRole } from '@/lib/projects/project-step-path';
import { resolveChecklistItemFromStepParam } from '@/lib/slug';

/**
 * Where a notification's Open goes for the person reading it (owner, 12 Dec 2026).
 *
 * A notification stores one link, written for the role it was sent to. Some writers store a link
 * into another role's pages, for example `/app/manager/approvals` sent to an admin, and the proxy
 * sends anyone outside that role back to their home page (`src/lib/proxy-routes.ts`). So the link
 * is checked at display time, for the reader's role:
 *
 *   1. A link outside /app, a link in the reader's own pages, or any link for the super admin
 *      (who may open every role's pages) stays as it is.
 *   2. A link to a checklist step opens the same step in the reader's pages.
 *   3. A link to a client record opens the reader's record of that client.
 *   4. A page the reader's role also has (Approvals, Registrations, a filing) opens there.
 *   5. Otherwise the reader's record of the client, or the reader's home page.
 *
 * Kept pure so the bell, the pop-up, the history page and the client page share one answer.
 */

type AppSegment = 'super' | 'admin' | 'manager' | 'lead' | 'client';

/**
 * The first part of the address after `/app/<segment>/` of every page each role has. A test checks
 * each one against the `app/app` folders, so a removed page fails the test.
 */
export const ROLE_PAGE_SECTIONS: Record<AppSegment, ReadonlySet<string>> = {
  super: new Set([
    'agent-results', 'agent-settings', 'agents', 'announcements', 'ask', 'assist-runs', 'dashboard', 'growth',
    'live-portal', 'notifications', 'onboarding', 'practice', 'profile', 'projects', 'receivables', 'reports',
    'requests', 'risks', 'settings', 'team', 'vault', 'watch',
  ]),
  admin: new Set([
    'agent-results', 'agent-settings', 'agents', 'analytics', 'announcements', 'approvals', 'ask', 'ask-vcfo',
    'assist-runs', 'audit-log', 'budgets', 'compliance', 'compliances', 'dashboard', 'engagements', 'firm-settings',
    'incorporation', 'knowledge-bank', 'labour-registers', 'live-portal', 'mail', 'managers', 'mis', 'notifications',
    'onboarding', 'overview', 'people', 'profile', 'projects', 'receivables', 'registrations', 'requests', 'settings',
    'team', 'tools', 'vault', 'watch',
  ]),
  manager: new Set([
    'agents', 'analytics', 'announcements', 'approvals', 'ask', 'assist-runs', 'audit-log', 'budgets', 'compliance',
    'compliances', 'dashboard', 'engagements', 'incorporation', 'knowledge-bank', 'labour-registers', 'live-portal',
    'mail', 'mis', 'notifications', 'onboarding', 'overview', 'people', 'profile', 'projects', 'receivables',
    'registrations', 'requests', 'settings', 'team', 'tools', 'vault', 'watch', 'work',
  ]),
  lead: new Set([
    'analytics', 'announcements', 'ask', 'assist-runs', 'audit-log', 'budgets', 'clients', 'compliance', 'compliances',
    'engagements', 'incorporation', 'knowledge-bank', 'labour-registers', 'live-portal', 'mail', 'mis',
    'notifications', 'profile', 'receivables', 'registrations', 'requests', 'settings', 'tasks', 'today', 'tools',
    'vault', 'watch',
  ]),
  client: new Set([
    'announcements', 'ask', 'audit', 'board-resolution', 'budgets', 'compliances', 'credentials', 'documents',
    'incorporation', 'labour-registers', 'learn', 'library', 'messages', 'notifications', 'overview', 'profile',
    'progress', 'registrations', 'requests', 'settings', 'team',
  ]),
};

const SEGMENTS = new Set<string>(Object.keys(ROLE_PAGE_SECTIONS));

/** Pages that belong to one client record: they differ per role, so they never swap as they are. */
const RECORD_SECTIONS = new Set(['projects', 'engagements', 'board-resolution']);

/** The board resolution steps live on the board resolution page for the lead and the client. */
const BOARD_RESOLUTION_STEPS = new Set(['pre-2', 'pre-3']);

function isAppSegment(value: string): value is AppSegment {
  return SEGMENTS.has(value);
}

/** The client record key in a link (`/projects/<key>` or `/engagements/<key>`), if any. */
function recordKeyOf(path: string): string | null {
  const m = path.match(/\/(?:projects|engagements)\/([^/?#]+)/);
  if (!m) return null;
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return m[1];
  }
}

/** The checklist step the notification names: its `itemId`, else the `/step/<slug>` of its link. */
export function notificationChecklistItemId(item: { itemId?: string | null; href?: string | null }): string | null {
  const id = item.itemId?.trim();
  if (id && getItem(id)) return id;
  const m = item.href?.match(/\/step\/([^/?#]+)/);
  if (!m) return null;
  return resolveChecklistItemFromStepParam(m[1])?.id ?? null;
}

/**
 * The link of a notification for the reader's role. `href` must already be navigable (not empty
 * and not `#`); see `notificationOpenHref` for the whole rule.
 */
export function resolveNotificationHrefForRole(
  href: string,
  role: string | null | undefined,
  item: { engagementId?: string | null; itemId?: string | null },
): string {
  if (!href.startsWith('/app/')) return href;
  // Old /app/intern links: the proxy moves them to /app/lead for everyone.
  const path = href === '/app/intern' || href.startsWith('/app/intern/') || href.startsWith('/app/intern?') || href.startsWith('/app/intern#')
    ? `/app/lead${href.slice('/app/intern'.length)}`
    : href;
  if (!role || role === 'super_admin' || !isValidDbRole(role)) return path;
  const own = roleAppSegment(role);
  if (!isAppSegment(own)) return path;

  const parts = path.split(/[?#]/)[0]!.split('/');
  const seg = parts[2] ?? '';
  if (seg === own || !isAppSegment(seg)) return path;

  const record = recordKeyOf(path);
  const engagementId = item.engagementId?.trim() || null;
  const project = { id: engagementId ?? record ?? '', slug: record ?? engagementId ?? '' };
  // A client has one record, so its pages need no record key.
  const hasProject = Boolean(project.id) || role === 'client';

  const itemId = notificationChecklistItemId({ itemId: item.itemId, href: path });
  if (itemId && hasProject) {
    return stepPathForRole(role, project, itemId, { boardResolution: BOARD_RESOLUTION_STEPS.has(itemId) });
  }

  const section = parts[3] ?? '';
  if (RECORD_SECTIONS.has(section) || section === 'incorporation') {
    if (hasProject) return projectPathForRole(role, project);
  } else if (section && ROLE_PAGE_SECTIONS[own].has(section)) {
    return `/app/${own}${path.slice(`/app/${seg}`.length)}`;
  }
  if (hasProject) return projectPathForRole(role, project);
  return roleHomePath(role);
}
