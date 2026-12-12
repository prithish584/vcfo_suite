import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { authSecrets } from '@/auth/secrets';

/**
 * APPROVE FROM EMAIL (owner answer Q12, Dec 2026) — the signed link in an approval email.
 *
 * A link names one approver, one engagement, one step, one action (accept or send back) and the
 * round of waiting it was sent for (the step's "waiting since" stamp). It is signed with
 * AUTH_SECRET (AUTH_SECRET_PREVIOUS still verifies after a rotation), carries a random id that the
 * server records when the link is used (`approval_link_uses`), and lapses after
 * APPROVAL_LINK_TTL_HOURS. Opening the link changes nothing: the page asks the person to confirm,
 * and only that form's POST acts, so mail scanners that open links do no harm.
 */

export const APPROVAL_LINK_TTL_HOURS = 72;

export type ApprovalLinkAction = 'accept' | 'reject';

export interface ApprovalLink {
  /** The link's own random id; a used id is refused. */
  linkId: string;
  approverId: string;
  engagementDbId: string;
  stepId: string;
  action: ApprovalLinkAction;
  /** The round of waiting the link was sent for. */
  since: string;
  /** Expiry, ms since epoch. */
  exp: number;
}

export type ApprovalLinkFailure = 'malformed' | 'bad_signature' | 'expired';

const LABEL = 'approval-email-action-v1';

function keys(): Buffer[] {
  const secrets = authSecrets();
  if (secrets.length === 0) throw new Error('AUTH_SECRET is required for approval links');
  return secrets.map((s) => createHmac('sha256', s).update(LABEL).digest());
}

export function signApprovalLink(
  input: Omit<ApprovalLink, 'linkId' | 'exp'> & { linkId?: string },
  now: number = Date.now(),
): string {
  const body = {
    v: 1,
    j: input.linkId ?? randomBytes(16).toString('base64url'),
    a: input.approverId,
    e: input.engagementDbId,
    i: input.stepId,
    x: input.action,
    s: input.since,
    exp: now + APPROVAL_LINK_TTL_HOURS * 3_600_000,
  };
  const payload = Buffer.from(JSON.stringify(body), 'utf8').toString('base64url');
  const sig = createHmac('sha256', keys()[0]!).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

/** The link, or why it was refused. Never throws for a bad token. */
export function readApprovalLink(
  token: string | null | undefined,
  now: number = Date.now(),
): { ok: true; link: ApprovalLink } | { ok: false; reason: ApprovalLinkFailure } {
  const parts = (token ?? '').split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return { ok: false, reason: 'malformed' };
  const [payload, sig] = parts as [string, string];
  const got = Buffer.from(sig, 'base64url');
  const signed = keys().some((key) => {
    const expected = createHmac('sha256', key).update(payload).digest();
    return got.length === expected.length && timingSafeEqual(got, expected);
  });
  if (!signed) return { ok: false, reason: 'bad_signature' };
  let p: Record<string, unknown>;
  try {
    p = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Record<string, unknown>;
  } catch {
    return { ok: false, reason: 'malformed' };
  }
  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v : null);
  const linkId = str(p.j);
  const approverId = str(p.a);
  const engagementDbId = str(p.e);
  const stepId = str(p.i);
  const since = str(p.s);
  const action = p.x === 'accept' || p.x === 'reject' ? p.x : null;
  const exp = typeof p.exp === 'number' && Number.isFinite(p.exp) ? p.exp : null;
  if (p.v !== 1 || !linkId || !approverId || !engagementDbId || !stepId || !since || !action || exp === null) {
    return { ok: false, reason: 'malformed' };
  }
  if (now > exp) return { ok: false, reason: 'expired' };
  return { ok: true, link: { linkId, approverId, engagementDbId, stepId, action, since, exp } };
}

/** The confirm page for a link, as a path inside the site. */
export function approvalLinkPath(token: string): string {
  return `/approval-link?t=${encodeURIComponent(token)}`;
}
