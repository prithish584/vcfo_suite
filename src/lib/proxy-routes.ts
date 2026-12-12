import { isValidDbRole, type Role } from '@/lib/auth';
import { postLoginPath, roleHomePath } from '@/lib/auth-routes';
import { isReceivablesStaffRole } from '@/lib/receivables/roles';
import { CHANGE_PASSWORD_PATH } from '@/lib/password/policy';
import { shortAppPathTarget } from '@/lib/access/app-pages';

/**
 * The request-path decisions of `proxy.ts`, kept free of Next.js and Auth.js so they can be unit
 * tested. The proxy reads the role from the session JWT at the edge and calls `proxyRedirect`.
 *
 *   - Signed out on /app/* or /receivables/manager goes to /login?next=<path>.
 *   - Signed out on the client partner pages (/receivables and its sub-pages) goes to
 *     /receivables/login?next=<path and query>. The partner login and set-password pages stay public.
 *   - Signed in on / or /login goes to the role home.
 *   - A client partner is kept out of /app and /receivables/manager and sent to /receivables.
 *   - Staff who open a partner page go to /receivables/manager (editors) or their role home.
 *   - On /app the URL segment must match the role; the super admin may enter every segment. A firm
 *     admin viewing as someone (roles plus) may also enter that person's segment.
 *   - An old /app/intern/... link goes to the same page under /app/lead/... for everyone.
 *   - A short address, /app/<page>, goes to that page in the person's own workspace.
 *   - A person who must change the password (audit I-058) goes to /change-password from every
 *     page. A signed-out visitor of /change-password goes to /login.
 *   - A shared view, /receivables/s/<token> (Phase 10), is let through for everyone, signed out
 *     or not, because the page itself decides who may see it. A signed-in person who lands on the
 *     partner login with `?next=` set to a shared view goes straight to it.
 */

const ROLE_SEGMENT: Partial<Record<Role, string>> = {
  super_admin: 'super',
  admin: 'admin',
  manager: 'manager',
  intern: 'lead',
  client: 'client',
  developer: 'dev',
};

const ALL_SEGMENTS = new Set(['super', 'admin', 'manager', 'lead', 'client', 'dev']);

/** The partner pages a signed-out visitor may open: the login page and the invite's set-password page. */
export function isPublicReceivablesPath(path: string): boolean {
  return (
    path === '/receivables/login' ||
    path === '/receivables/set-password' ||
    path.startsWith('/receivables/set-password/') ||
    // A receivables team member's new login (owner, 20 Nov 2026).
    path === '/receivables/team-password'
  );
}

/** A shared receivables view, /receivables/s/<token>; the page applies the link's visibility rule. */
export function isReceivablesSharePath(path: string): boolean {
  return path.startsWith('/receivables/s/') && path.length > '/receivables/s/'.length;
}

export function isReceivablesManagerPath(path: string): boolean {
  return path === '/receivables/manager' || path.startsWith('/receivables/manager/');
}

/** A client partner page that needs a partner session: /receivables and its sub-pages, bar the manager area and the public pages. */
export function isReceivablesPartnerPath(path: string): boolean {
  if (path !== '/receivables' && !path.startsWith('/receivables/')) return false;
  return !isReceivablesManagerPath(path) && !isPublicReceivablesPath(path) && !isReceivablesSharePath(path);
}

/** The /app/lead address of an old /app/intern one, or null for any other path. */
export function movedLeadPath(path: string): string | null {
  if (path === '/app/intern' || path.startsWith('/app/intern/')) return `/app/lead${path.slice('/app/intern'.length)}`;
  return null;
}

/** The role home, or /login for a role this build does not know. */
function homeFor(role: string): string {
  return isValidDbRole(role) ? roleHomePath(role) : '/login';
}

function loginRedirect(loginPath: string, next: string): string {
  return `${loginPath}?${new URLSearchParams({ next }).toString()}`;
}

/**
 * Audit I-058: a person who must still change the password goes to the change-password page from
 * every other page. `next` keeps the page they asked for, except the home and sign-in pages.
 */
function passwordChangeRedirect(path: string, search: string): string | null {
  if (path === CHANGE_PASSWORD_PATH) return null;
  // A sign-in page passes on its own `next`; the page checks it again before it is used.
  const next =
    path === '/login' || path === '/receivables/login' ? new URLSearchParams(search).get('next') : path === '/' ? null : `${path}${search}`;
  return next ? `${CHANGE_PASSWORD_PATH}?${new URLSearchParams({ next }).toString()}` : CHANGE_PASSWORD_PATH;
}

/**
 * Where the proxy should redirect this request, or null to let it through. `search` is the raw
 * query string including its leading `?` (empty when there is none). `role` is the session role,
 * or null when signed out.
 */
export function proxyRedirect(
  path: string,
  search: string,
  role: string | null | undefined,
  opts: { mustChangePassword?: boolean; viewAsRole?: string | null } = {},
): string | null {
  if (role && opts.mustChangePassword) return passwordChangeRedirect(path, search);
  if (!role && path === CHANGE_PASSWORD_PATH) return loginRedirect('/login', path);
  if (isReceivablesSharePath(path)) return null;
  // The project lead's pages moved from /app/intern to /app/lead (owner, 10 Nov 2026). Old
  // bookmarks, emails and notification links keep working: they go to the same page there.
  const moved = movedLeadPath(path);
  if (moved) return `${moved}${search}`;
  const isApp = path === '/app' || path.startsWith('/app/');
  const isManager = isReceivablesManagerPath(path);
  const isPartnerPage = isReceivablesPartnerPath(path);
  const isAuthPage = path === '/login' || path === '/';
  const isPartnerLogin = path === '/receivables/login';

  if (!role) {
    if (isApp || isManager) return loginRedirect('/login', path);
    if (isPartnerPage) return loginRedirect('/receivables/login', `${path}${search}`);
    return null;
  }

  if (role === 'partner') {
    if (isApp || isManager || isAuthPage) return '/receivables';
    if (isPartnerLogin) {
      const next = new URLSearchParams(search).get('next');
      return postLoginPath('partner', next);
    }
    return null;
  }

  // View as (roles plus): the viewed person's workspace is home while the view is on.
  const viewAsSeg = opts.viewAsRole && isValidDbRole(opts.viewAsRole) ? ROLE_SEGMENT[opts.viewAsRole] : undefined;
  if (isAuthPage) return viewAsSeg && opts.viewAsRole ? homeFor(opts.viewAsRole) : homeFor(role);

  if (isPartnerLogin) {
    const next = new URLSearchParams(search).get('next');
    if (next && isReceivablesSharePath(next) && isValidDbRole(role)) return postLoginPath(role, next);
  }

  if (isPartnerPage || isPartnerLogin) {
    return isReceivablesStaffRole(role) ? '/receivables/manager' : homeFor(role);
  }

  if (isApp) {
    // One set of web addresses (docs/specs/access-control/ONE-APP.md): /app/<page> opens that
    // page in the person's own workspace, so a shared link works for every role.
    const short = shortAppPathTarget(path, role);
    if (short) return `${short}${search}`;
    const seg = path.split('/')[2];
    if (seg && ALL_SEGMENTS.has(seg)) {
      // Bird's-eye: the super admin may enter any workspace segment.
      if (role === 'super_admin') return null;
      if (viewAsSeg && seg === viewAsSeg) return null;
      const expected = isValidDbRole(role) ? ROLE_SEGMENT[role] : undefined;
      if (expected && seg !== expected) return homeFor(role);
    }
  }

  return null;
}
