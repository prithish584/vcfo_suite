/**
 * G11 in the live browser after the start (LB-02). Suite checks the portal host once, when it
 * builds the start URL. The browser then follows redirects, links and pop-ups anywhere, so the
 * broker holds every page to the session's own hosts:
 *
 *  - the host of the signed start URL, always;
 *  - the other hosts of the same portal pack, when Suite sends them (`allowedHosts`), for a portal
 *    that moves between its own sites (for example GST's www, reg and services hosts).
 *
 * A pop-up on any other host is closed, never adopted. A main-frame navigation to another host
 * pauses the fill until the person brings the portal back and resumes.
 */
import type { SessionStartBody } from '../../../src/lib/live-browser/contract';

function hostOf(url: string): string | null {
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.hostname.toLowerCase() : null;
  } catch {
    return null;
  }
}

/** The hosts one session may show: the start URL's host and the pack hosts Suite signed with it. */
export function sessionHosts(start: Pick<SessionStartBody, 'startUrl' | 'allowedHosts'>): string[] {
  const out = new Set<string>();
  const first = hostOf(start.startUrl);
  if (first) out.add(first);
  for (const h of start.allowedHosts ?? []) if (typeof h === 'string' && h.trim()) out.add(h.trim().toLowerCase());
  return [...out];
}

/**
 * True when a page at this URL may stay in the session. `about:blank` is a page that has not
 * loaded yet. Any other scheme (file:, data:, chrome:) and any other host is outside. A `*.x`
 * entry matches subdomains of x only, the same rule as `packHasHost` in Suite.
 */
export function urlAllowed(url: string, hosts: readonly string[]): boolean {
  if (url === 'about:blank') return true;
  const host = hostOf(url);
  if (!host) return false;
  return hosts.some((h) => (h.startsWith('*.') ? host.endsWith(h.slice(1)) : host === h));
}

/** The host to name in a message, or the scheme when there is no host. */
export function shownHost(url: string): string {
  try {
    const u = new URL(url);
    return u.hostname || u.protocol;
  } catch {
    return 'an unknown page';
  }
}
