/**
 * View as a user (roles plus, owner Q4): the cookie's name and the rules that need no secret.
 * Edge-safe (no Node crypto), so `proxy.ts` can read which workspace the admin is looking at.
 *
 * The cookie is `<payload>.<signature>`: `payload` is base64url JSON `{ b, t, r, e }` (the admin's
 * profile id, the viewed person's profile id, their role, the expiry in ms). The proxy reads `r`
 * without checking the signature; that only lets the admin open the viewed person's pages. The
 * server guard checks the signature, the expiry and that `b` is the signed-in admin before any data
 * is read as the viewed person (src/lib/access/view-as.ts, src/auth/guards.ts).
 */

export const VIEW_AS_COOKIE = 'vcfo_view_as';

/** How long one view lasts. The admin starts it again after this. */
export const VIEW_AS_TTL_MS = 30 * 60_000;

export interface ViewAsPayload {
  /** The admin who is looking (profile id). */
  b: string;
  /** The person being viewed (profile id). */
  t: string;
  /** The viewed person's role. */
  r: string;
  /** Expiry, ms since epoch. */
  e: number;
}

/** The roles each viewer may view as. Never the super admin, never a client, partner or developer. */
const VIEWABLE: Record<string, readonly string[]> = {
  super_admin: ['admin', 'manager', 'intern'],
  admin: ['manager', 'intern'],
};

/** True when a person of `viewerRole` may view the app as a person of `targetRole`. */
export function mayViewAs(viewerRole: string, targetRole: string): boolean {
  return (VIEWABLE[viewerRole] ?? []).includes(targetRole);
}

function base64UrlDecode(value: string): string {
  const b64 = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
  return atob(padded);
}

/** The payload of a cookie value, unchecked. Null for anything malformed. */
export function readViewAsPayload(value: string | undefined | null): ViewAsPayload | null {
  const [payload, sig] = (value ?? '').split('.');
  if (!payload || !sig) return null;
  try {
    const p = JSON.parse(base64UrlDecode(payload)) as Partial<ViewAsPayload>;
    if (typeof p.b !== 'string' || typeof p.t !== 'string' || typeof p.r !== 'string' || typeof p.e !== 'number') return null;
    return { b: p.b, t: p.t, r: p.r, e: p.e };
  } catch {
    return null;
  }
}

/**
 * For the proxy only: the viewed person's role when the cookie looks current and the session role
 * may view that role. Not a proof; the guard checks the signature.
 */
export function viewAsRoleForRouting(value: string | undefined | null, sessionRole: string | null | undefined, now = Date.now()): string | null {
  const p = readViewAsPayload(value);
  if (!p || !sessionRole || p.e <= now) return null;
  return mayViewAs(sessionRole, p.r) ? p.r : null;
}
