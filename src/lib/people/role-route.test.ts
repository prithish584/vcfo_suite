// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';

/**
 * POST /api/admin/people/[id]/role: firm admins and the super admin reach the repository; a success
 * writes one audit entry and clears the guard's cached lookups.
 */

let caller: AuthContext | null = null;
const clearGuardLookups = vi.fn();
vi.mock('@/auth/guards', () => ({
  requireAdmin: async () => {
    if (!caller) return { ok: false, status: 401, error: 'Unauthorized' };
    if (caller.role !== 'admin' && caller.role !== 'super_admin') return { ok: false, status: 403, error: 'Requires admin role' };
    return { ok: true, ctx: caller };
  },
  clearGuardLookups: () => clearGuardLookups(),
}));

const recordAuditEvent = vi.fn(async () => undefined);
vi.mock('@/db/repositories/audit-events', () => ({ recordAuditEvent: (...a: unknown[]) => recordAuditEvent(...(a as [])) }));

const changeStaffRole = vi.fn();
vi.mock('@/db/repositories/profiles', () => ({ changeStaffRole: (...a: unknown[]) => changeStaffRole(...a) }));

const { POST } = await import('../../../app/api/admin/people/[id]/role/route');

const owner: AuthContext = { userId: 'owner', email: 'o@x.test', name: 'Owner', role: 'super_admin' };
const params = { params: Promise.resolve({ id: 'p1' }) };
const post = (body: unknown) =>
  POST(
    new Request('http://x/api/admin/people/p1/role', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }),
    params,
  );

beforeEach(() => {
  vi.clearAllMocks();
  caller = owner;
});

describe('POST /api/admin/people/[id]/role', () => {
  it('refuses a manager before the repository', async () => {
    caller = { ...owner, role: 'manager' };
    const res = await post({ role: 'admin' });
    expect(res.status).toBe(403);
    expect(changeStaffRole).not.toHaveBeenCalled();
  });

  it('rejects a role other than admin or manager', async () => {
    const res = await post({ role: 'super_admin' });
    expect(res.status).toBe(400);
    expect(changeStaffRole).not.toHaveBeenCalled();
  });

  it('makes an admin, writes the audit entry and clears cached lookups', async () => {
    changeStaffRole.mockResolvedValue({ id: 'p1', name: 'Priya', email: 'p@x', previousRole: 'manager', role: 'admin' });
    const res = await post({ role: 'admin' });
    expect(res.status).toBe(200);
    expect(changeStaffRole).toHaveBeenCalledWith(owner, 'p1', 'admin');
    expect(clearGuardLookups).toHaveBeenCalled();
    expect(recordAuditEvent).toHaveBeenCalledWith(
      owner,
      expect.objectContaining({
        action: 'account.role_change',
        summary: 'Changed Priya from project manager to firm admin',
        metadata: expect.objectContaining({ profileId: 'p1', previousRole: 'manager', role: 'admin' }),
      }),
    );
  });

  it('turns the owner rule and the last-admin rule into 403 with a plain message', async () => {
    changeStaffRole.mockRejectedValueOnce(new Error('only_admins_manage_admins'));
    let res = await post({ role: 'admin' });
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe('Only a firm admin can make or remove a firm admin.');
    changeStaffRole.mockRejectedValueOnce(new Error('cannot_remove_last_admin'));
    res = await post({ role: 'manager' });
    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe('The firm must keep at least one firm admin.');
    expect(recordAuditEvent).not.toHaveBeenCalled();
  });
});
