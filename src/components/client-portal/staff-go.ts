import { portalHref, type PortalRouteKey } from './routes';
import { recordItemHref } from '@/views/compliances/compliance-scope';

const CLIENT_BASE = '/app/client/';

/** Client portal pages that have a tab on the staff client record, by their first path segment. */
const TAB_OF_PAGE: Record<string, string> = {
  registrations: 'registrations',
  documents: 'documents',
  team: 'team',
};

function tab(projectHref: string, key: string): string {
  return `${projectHref}?tab=${key}`;
}

/** The path's segments, decoded; null when one is not valid percent-encoding (`%E0%A4`). */
function decodedParts(bare: string): string[] | null {
  try {
    return bare.split('/').filter(Boolean).map(decodeURIComponent);
  } catch {
    return null;
  }
}

/**
 * Where a client-portal target opens for staff: the matching tab of the client's record, never the
 * client's own portal route. `target` is a portal route key (`'calendar'`) or a portal path
 * (`/app/client/compliances/obligations/tasks/t1`); anything without a tab opens the record itself.
 */
export function staffRecordTarget(target: string, projectHref: string): string {
  const path = target.startsWith('/') ? target : portalHref(target as PortalRouteKey);
  if (!path || !path.startsWith(CLIENT_BASE)) return projectHref;
  const [bare = ''] = path.slice(CLIENT_BASE.length).split(/[?#]/);
  const parts = decodedParts(bare);
  if (!parts) return projectHref;
  const [page, section, a, b] = parts;
  if (page === 'compliances') {
    if (section === 'calendar' || !section) return tab(projectHref, 'calendar');
    if (section === 'filings') return tab(projectHref, 'filings');
    if (section === 'obligations') {
      if (a === 'meetings' && b) return recordItemHref(projectHref, 'compliances', b, 'meeting');
      if (a === 'tasks' && b) return recordItemHref(projectHref, 'compliances', b, 'task');
      if (a && b && a !== 'meetings') return recordItemHref(projectHref, 'compliances', `${a}~${b}`);
      return tab(projectHref, 'compliances');
    }
    return projectHref;
  }
  if (page === 'registrations' && section) return recordItemHref(projectHref, 'registrations', section);
  const key = page ? TAB_OF_PAGE[page] : undefined;
  return key ? tab(projectHref, key) : projectHref;
}
