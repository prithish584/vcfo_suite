import { createHmac, timingSafeEqual } from 'node:crypto';
import { authSecrets } from '@/auth/secrets';

/**
 * BOOKING LINKS — the signed token in the demo confirmation's "Pick a time" and "Change time"
 * links (17 Dec 2026). The visitor has no account, so the token is the only proof: it names one
 * demo request, is signed with AUTH_SECRET (AUTH_SECRET_PREVIOUS still verifies after a
 * rotation) and expires after `DEMO_LINK_MAX_AGE_DAYS`. The request id alone is never accepted.
 */

export const DEMO_LINK_MAX_AGE_DAYS = 30;

function keys(): Buffer[] {
  const secrets = authSecrets();
  if (secrets.length === 0) throw new Error('AUTH_SECRET is required for demo booking links');
  return secrets.map((s) => createHmac('sha256', s).update('demo-booking-link').digest());
}

export function signDemoBookingLink(requestId: string, now: number = Date.now()): string {
  const payload = Buffer.from(JSON.stringify({ r: requestId, t: now }), 'utf8').toString('base64url');
  const sig = createHmac('sha256', keys()[0]!).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

/** The request id the token names, or null when it is forged, malformed or too old. */
export function verifyDemoBookingLink(token: string, now: number = Date.now(), maxAgeDays = DEMO_LINK_MAX_AGE_DAYS): string | null {
  const [payload, sig, extra] = (token ?? '').split('.');
  if (!payload || !sig || extra !== undefined) return null;
  const got = Buffer.from(sig, 'base64url');
  const ok = keys().some((key) => {
    const expected = createHmac('sha256', key).update(payload).digest();
    return got.length === expected.length && timingSafeEqual(got, expected);
  });
  if (!ok) return null;
  try {
    const p = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as { r?: unknown; t?: unknown };
    if (typeof p.r !== 'string' || typeof p.t !== 'number') return null;
    if (p.t > now + 60_000 || now - p.t > maxAgeDays * 86_400_000) return null;
    return p.r;
  } catch {
    return null;
  }
}

/** The public page where the visitor picks or changes a time. */
export function demoBookingUrl(base: string, token: string): string {
  return `${base.replace(/\/$/, '')}/demo/time?t=${encodeURIComponent(token)}`;
}
