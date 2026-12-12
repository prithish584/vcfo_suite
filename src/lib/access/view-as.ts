import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { authSecrets } from '@/auth/secrets';
import { VIEW_AS_TTL_MS, mayViewAs, readViewAsPayload, type ViewAsPayload } from './view-as-cookie';

/**
 * View as a user (roles plus, owner Q4): signing and checking the cookie. The signature uses
 * AUTH_SECRET (AUTH_SECRET_PREVIOUS still checks after a rotation), so a cookie typed by hand never
 * swaps whose data is read.
 */

function keys(): Buffer[] {
  const secrets = authSecrets();
  if (secrets.length === 0) throw new Error('AUTH_SECRET is required to view as a user');
  return secrets.map((s) => createHmac('sha256', s).update('access-view-as').digest());
}

export function signViewAs(input: { by: string; target: string; role: string }, now = Date.now()): { value: string; expiresAt: number } {
  const e = now + VIEW_AS_TTL_MS;
  const payload = Buffer.from(JSON.stringify({ b: input.by, t: input.target, r: input.role, e }), 'utf8').toString('base64url');
  const sig = createHmac('sha256', keys()[0]!).update(payload).digest('base64url');
  return { value: `${payload}.${sig}`, expiresAt: e };
}

/**
 * The checked payload, or null. It must be signed by us, not expired, made by this viewer
 * (`viewerId`), and allowed for the viewer's role.
 */
export function verifyViewAs(value: string | undefined | null, viewer: { id: string; role: string }, now = Date.now()): ViewAsPayload | null {
  const p = readViewAsPayload(value);
  if (!p) return null;
  const [payload, sig] = (value ?? '').split('.');
  let got: Buffer;
  try {
    got = Buffer.from(sig!, 'base64url');
  } catch {
    return null;
  }
  const signed = keys().some((key) => {
    const expected = createHmac('sha256', key).update(payload!).digest();
    return got.length === expected.length && timingSafeEqual(got, expected);
  });
  if (!signed) return null;
  if (p.e <= now || p.b !== viewer.id || p.t === viewer.id) return null;
  if (!mayViewAs(viewer.role, p.r)) return null;
  return p;
}
