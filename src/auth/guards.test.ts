import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The sessions contract in `currentContext` (G-25): a revoked `sid` gets no
 * context, a token without `sid` keeps working, and last seen is written for
 * the person and the device.
 */

let sessionUser: Record<string, unknown> | undefined;
vi.mock('./config', () => ({ auth: async () => (sessionUser ? { user: sessionUser } : null) }));

let profileRow: Record<string, unknown> | undefined;
const chain = {
  select: () => chain,
  from: () => chain,
  where: () => chain,
  limit: () => Promise.resolve(profileRow ? [profileRow] : []),
};
vi.mock('@/db/client', () => ({ db: { select: () => chain.select() } }));

const systemIsSessionActive = vi.fn();
const systemTouchLastSeen = vi.fn();
vi.mock('@/db/repositories/user-sessions', () => ({
  systemIsSessionActive: (...a: unknown[]) => systemIsSessionActive(...a),
  systemTouchLastSeen: (...a: unknown[]) => systemTouchLastSeen(...a),
}));

let requestHeaders: Record<string, string> = {};
vi.mock('next/headers', () => ({ headers: async () => new Headers(requestHeaders) }));

const { requireAuth, requireOwnAccount, requireAdmin, requirePasswordChangeAccess, clearGuardLookups } = await import('./guards');

const ME = '11111111-1111-4111-8111-111111111111';
const SID = '33333333-3333-4333-8333-333333333333';

beforeEach(() => {
  requestHeaders = {};
  clearGuardLookups();
  systemIsSessionActive.mockReset();
  systemTouchLastSeen.mockReset();
  sessionUser = { id: ME, email: 'me@sbc.in', role: 'admin', sid: SID };
  profileRow = { id: ME, email: 'me@sbc.in', name: 'Me', role: 'admin', internId: null, clientId: null, status: 'active' };
});

describe('currentContext sessions', () => {
  it('accepts an active device and carries its id', async () => {
    systemIsSessionActive.mockResolvedValue(true);
    const g = await requireAuth();
    expect(g.ok).toBe(true);
    if (g.ok) expect(g.ctx.sessionId).toBe(SID);
    expect(systemIsSessionActive).toHaveBeenCalledWith(SID, ME);
    expect(systemTouchLastSeen).toHaveBeenCalledWith(ME, SID);
  });

  it('refuses a revoked device', async () => {
    systemIsSessionActive.mockResolvedValue(false);
    expect(await requireAuth()).toEqual({ ok: false, status: 401, error: 'Not authenticated' });
    expect(await requireAdmin()).toMatchObject({ ok: false, status: 401 });
    expect(systemTouchLastSeen).not.toHaveBeenCalled();
  });

  it('keeps a token from before devices were tracked working', async () => {
    sessionUser = { id: ME, email: 'me@sbc.in', role: 'admin' };
    const g = await requireAuth();
    expect(g.ok).toBe(true);
    if (g.ok) expect(g.ctx.sessionId).toBeUndefined();
    expect(systemIsSessionActive).not.toHaveBeenCalled();
    expect(systemTouchLastSeen).toHaveBeenCalledWith(ME, undefined);
  });

  it('lets a developer reach their own account routes only', async () => {
    systemIsSessionActive.mockResolvedValue(true);
    profileRow = { ...profileRow, role: 'developer' };
    expect(await requireAuth()).toMatchObject({ ok: false, status: 401 });
    expect(await requireOwnAccount()).toMatchObject({ ok: true });
  });
});

describe('currentContext shared lookup', () => {
  it('ten calls at once read the profile, its access role and the session once', async () => {
    systemIsSessionActive.mockResolvedValue(true);
    const selects = vi.spyOn(chain, 'select');
    const all = await Promise.all(Array.from({ length: 10 }, () => requireAuth()));
    expect(all.every((g) => g.ok)).toBe(true);
    // One read of the profile and one of its access role (docs/specs/access-control/PLAN.md).
    expect(selects).toHaveBeenCalledTimes(2);
    expect(systemIsSessionActive).toHaveBeenCalledTimes(1);
    selects.mockRestore();
  });

  it('a failed lookup is not kept', async () => {
    systemIsSessionActive.mockRejectedValueOnce(new Error('db down')).mockResolvedValue(true);
    await expect(requireAuth()).rejects.toThrow('db down');
    expect((await requireAuth()).ok).toBe(true);
  });
});

describe('currentContext password change (audit I-058)', () => {
  beforeEach(() => {
    systemIsSessionActive.mockResolvedValue(true);
    profileRow = { ...profileRow, mustChangePassword: true };
  });

  it('answers every guard with 403 password_change_required', async () => {
    const refused = { ok: false, status: 403, error: 'password_change_required' };
    expect(await requireAuth()).toEqual(refused);
    expect(await requireAdmin()).toEqual(refused);
    expect(await requireOwnAccount()).toEqual(refused);
  });

  it('lets only the change-password guard through', async () => {
    const g = await requirePasswordChangeAccess();
    expect(g.ok).toBe(true);
    if (g.ok) expect(g.ctx.userId).toBe(ME);
  });

  it('never refuses a Microsoft sign-in (H1: the person may not know any password)', async () => {
    sessionUser = { ...sessionUser, authMethod: 'microsoft' };
    expect((await requireAuth()).ok).toBe(true);
    expect((await requireAdmin()).ok).toBe(true);
  });

  it('lets a person without the flag through every guard', async () => {
    profileRow = { ...profileRow, mustChangePassword: false };
    expect((await requireAuth()).ok).toBe(true);
    expect((await requirePasswordChangeAccess()).ok).toBe(true);
  });
});

describe('module gate (docs/specs/access-control/PLAN.md)', () => {
  beforeEach(() => {
    systemIsSessionActive.mockResolvedValue(true);
  });

  const asLead = (keys: string[]) => {
    sessionUser = { id: ME, email: 'me@sbc.in', role: 'intern', sid: SID };
    // The same stub row answers the profile read and the access role read.
    profileRow = { id: ME, email: 'me@sbc.in', name: 'Me', role: 'intern', internId: 'L1', clientId: null, status: 'active', keys };
  };

  it('refuses an API path whose module the person was not given', async () => {
    asLead(['mis.view']);
    requestHeaders = { 'x-vcfo-path': '/api/receivables/sheets', 'x-vcfo-method': 'GET' };
    expect(await requireAuth()).toEqual({ ok: false, status: 403, error: 'no_access:receivables.view' });
  });

  it('lets the module through, and refuses a write with only View', async () => {
    asLead(['mis.view']);
    requestHeaders = { 'x-vcfo-path': '/api/mis/books', 'x-vcfo-method': 'GET' };
    expect((await requireAuth()).ok).toBe(true);
    requestHeaders = { 'x-vcfo-path': '/api/mis/books/b1/months/2026-04', 'x-vcfo-method': 'PATCH' };
    expect(await requireAuth()).toMatchObject({ ok: false, status: 403, error: 'no_access:mis.edit' });
  });

  it('carries the keys on the context and leaves core paths open', async () => {
    asLead(['mis.view']);
    requestHeaders = { 'x-vcfo-path': '/api/my-day', 'x-vcfo-method': 'GET' };
    const g = await requireAuth();
    expect(g.ok).toBe(true);
    if (g.ok) expect(g.ctx.access).toEqual(['mis.view']);
  });

  it('never limits the super admin, and does nothing outside a request', async () => {
    sessionUser = { id: ME, email: 'me@sbc.in', role: 'super_admin', sid: SID };
    profileRow = { ...profileRow, role: 'super_admin', keys: [] };
    requestHeaders = { 'x-vcfo-path': '/api/receivables/sheets', 'x-vcfo-method': 'DELETE' };
    expect((await requireAuth()).ok).toBe(true);
    asLead([]);
    clearGuardLookups();
    requestHeaders = {};
    expect((await requireAuth()).ok).toBe(true);
  });
});
