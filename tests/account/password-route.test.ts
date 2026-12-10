// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * POST /api/account/password (audit I-058): the one API route a person who must change the
 * password may call. It checks the new password against the policy and clears the shared guard
 * lookup after a change, so the next request sees the cleared flag.
 */

const requirePasswordChangeAccess = vi.fn();
const clearGuardLookups = vi.fn();
vi.mock('@/auth/guards', () => ({
  requirePasswordChangeAccess: () => requirePasswordChangeAccess(),
  clearGuardLookups: () => clearGuardLookups(),
}));
const updateOwnPassword = vi.fn();
vi.mock('@/db/repositories/profiles', () => ({ updateOwnPassword: (...a: unknown[]) => updateOwnPassword(...a) }));
vi.mock('server-only', () => ({}));

const route = await import('../../app/api/account/password/route');

const ctx = { userId: 'u1', role: 'admin', email: 'a@sbc.in', name: 'A' };
const post = (b: unknown) =>
  route.POST(new Request('http://x', { method: 'POST', body: JSON.stringify(b), headers: { 'content-type': 'application/json' } }));

beforeEach(() => {
  vi.clearAllMocks();
  requirePasswordChangeAccess.mockResolvedValue({ ok: true, ctx });
});

describe('POST /api/account/password', () => {
  it('changes the password, then clears the guard lookup', async () => {
    updateOwnPassword.mockResolvedValue('ok');
    const res = await post({ currentPassword: 'SBC@2026', newPassword: 'river-lamp-orange-42' });
    expect(res.status).toBe(200);
    expect(updateOwnPassword).toHaveBeenCalledWith(ctx, 'SBC@2026', 'river-lamp-orange-42');
    expect(clearGuardLookups).toHaveBeenCalled();
  });

  it('answers a policy problem with 400, its code and plain text', async () => {
    const res = await post({ currentPassword: 'SBC@2026', newPassword: 'short' });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe('password_too_short');
    expect(body.message).toMatch(/at least 10 characters/);
    expect(updateOwnPassword).not.toHaveBeenCalled();
  });

  it('refuses the shared temporary password and the current password', async () => {
    let res = await post({ currentPassword: 'old-password-77', newPassword: 'SBC@2026    ' });
    expect((await res.json()).error).toBe('password_is_temporary');
    res = await post({ currentPassword: 'old-password-77', newPassword: 'old-password-77' });
    expect((await res.json()).error).toBe('password_same_as_current');
    expect(updateOwnPassword).not.toHaveBeenCalled();
  });

  it('answers a wrong current password with 401 and clears nothing', async () => {
    updateOwnPassword.mockResolvedValue('invalid_credentials');
    const res = await post({ currentPassword: 'wrong-one', newPassword: 'river-lamp-orange-42' });
    expect(res.status).toBe(401);
    expect(clearGuardLookups).not.toHaveBeenCalled();
  });

  it('answers a signed-out caller with the guard status', async () => {
    requirePasswordChangeAccess.mockResolvedValue({ ok: false, status: 401, error: 'Not authenticated' });
    const res = await post({ currentPassword: 'a', newPassword: 'river-lamp-orange-42' });
    expect(res.status).toBe(401);
    expect(updateOwnPassword).not.toHaveBeenCalled();
  });

  it('refuses a missing field', async () => {
    const res = await post({ newPassword: 'river-lamp-orange-42' });
    expect(res.status).toBe(400);
  });
});
