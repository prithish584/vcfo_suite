import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { APPROVAL_LINK_TTL_HOURS, approvalLinkPath, readApprovalLink, signApprovalLink } from './action-token';

const base = {
  approverId: 'p-1',
  engagementDbId: 'e-1',
  stepId: 'pre-3',
  action: 'accept' as const,
  since: '2026-12-10T05:00:00.000Z',
};
const NOW = Date.parse('2026-12-12T00:00:00Z');
const HOUR = 3_600_000;

describe('approval email links (Q12)', () => {
  const saved = { a: process.env.AUTH_SECRET, p: process.env.AUTH_SECRET_PREVIOUS };
  beforeEach(() => {
    process.env.AUTH_SECRET = 'test-secret-current';
    delete process.env.AUTH_SECRET_PREVIOUS;
  });
  afterEach(() => {
    process.env.AUTH_SECRET = saved.a;
    if (saved.p === undefined) delete process.env.AUTH_SECRET_PREVIOUS;
    else process.env.AUTH_SECRET_PREVIOUS = saved.p;
  });

  it('signs and reads back the approver, step, action and round', () => {
    const token = signApprovalLink(base, NOW);
    const read = readApprovalLink(token, NOW + HOUR);
    expect(read.ok).toBe(true);
    if (read.ok === false) return;
    expect(read.link).toMatchObject(base);
    expect(read.link.exp).toBe(NOW + APPROVAL_LINK_TTL_HOURS * HOUR);
    expect(read.link.linkId.length).toBeGreaterThan(10);
  });

  it('gives each link its own id, so one use cannot spend another', () => {
    const a = readApprovalLink(signApprovalLink(base, NOW), NOW);
    const b = readApprovalLink(signApprovalLink(base, NOW), NOW);
    expect(a.ok && b.ok).toBe(true);
    if (a.ok === false || b.ok === false) return;
    expect(a.link.linkId).not.toBe(b.link.linkId);
  });

  it('expires after 72 hours', () => {
    expect(APPROVAL_LINK_TTL_HOURS).toBe(72);
    const token = signApprovalLink(base, NOW);
    expect(readApprovalLink(token, NOW + 72 * HOUR).ok).toBe(true);
    expect(readApprovalLink(token, NOW + 72 * HOUR + 1)).toEqual({ ok: false, reason: 'expired' });
  });

  it('refuses a changed payload (another step, another action, another person)', () => {
    const token = signApprovalLink(base, NOW);
    const [payload, sig] = token.split('.');
    const body = JSON.parse(Buffer.from(payload!, 'base64url').toString('utf8'));
    for (const change of [{ x: 'reject' }, { i: 'pre-9' }, { a: 'p-2' }, { exp: NOW + 999 * HOUR }]) {
      const forged = Buffer.from(JSON.stringify({ ...body, ...change }), 'utf8').toString('base64url');
      expect(readApprovalLink(`${forged}.${sig}`, NOW)).toEqual({ ok: false, reason: 'bad_signature' });
    }
  });

  it('refuses a link signed with another secret and junk tokens', () => {
    const token = signApprovalLink(base, NOW);
    process.env.AUTH_SECRET = 'some-other-secret';
    expect(readApprovalLink(token, NOW)).toEqual({ ok: false, reason: 'bad_signature' });
    expect(readApprovalLink('', NOW)).toEqual({ ok: false, reason: 'malformed' });
    expect(readApprovalLink(null, NOW)).toEqual({ ok: false, reason: 'malformed' });
    expect(readApprovalLink('abc', NOW)).toEqual({ ok: false, reason: 'malformed' });
  });

  it('still reads a link signed before a secret rotation', () => {
    process.env.AUTH_SECRET = 'old-secret';
    const token = signApprovalLink(base, NOW);
    process.env.AUTH_SECRET = 'new-secret';
    process.env.AUTH_SECRET_PREVIOUS = 'old-secret';
    expect(readApprovalLink(token, NOW).ok).toBe(true);
  });

  it('builds the confirm page path with the token encoded', () => {
    expect(approvalLinkPath('a.b')).toBe('/approval-link?t=a.b');
  });
});
