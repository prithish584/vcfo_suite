import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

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
let cookieJar: Record<string, string> = {};
vi.mock('next/headers', () => ({
  headers: async () => new Headers(requestHeaders),
  cookies: async () => ({ get: (name: string) => (cookieJar[name] ? { name, value: cookieJar[name] } : undefined) }),
}));

const { requireAuth, requireOwnAccount, requireAdmin, requirePasswordChangeAccess, requireRealAdmin, clearGuardLookups, systemTokenContext } = await import('./guards');
const { signViewAs } = await import('@/lib/access/view-as');

const ME = '11111111-1111-4111-8111-111111111111';
const SID = '33333333-3333-4333-8333-333333333333';

beforeEach(() => {
  requestHeaders = {};
  cookieJar = {};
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

  it('lets a box open a role guard for its module, and marks the context (Zoho profiles, Z4 and Z5)', async () => {
    systemIsSessionActive.mockResolvedValue(true);
    asLead(['growth.view']);
    requestHeaders = { 'x-vcfo-path': '/api/super/growth/prospects', 'x-vcfo-method': 'GET' };
    const g = await requireAdmin();
    expect(g.ok).toBe(true);
    if (g.ok) {
      expect(g.ctx.gate).toEqual({ box: 'growth.view', byBox: true });
      expect(g.ctx.profile).toEqual({ id: ME, name: 'Me' });
    }
    clearGuardLookups();
    asLead(['announcements.view']);
    expect(await requireAdmin()).toMatchObject({ ok: false, status: 403 });
    clearGuardLookups();
    asLead(['onboarding.edit']);
    requestHeaders = { 'x-vcfo-path': '/api/onboarding/bulk', 'x-vcfo-method': 'POST' };
    expect(await requireAdmin()).toEqual({ ok: false, status: 403, error: 'Requires admin role' });
  });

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

describe('view as a user (roles plus)', () => {
  const LEAD = '22222222-2222-4222-8222-222222222222';
  const leadRow = { id: LEAD, email: 'lead@sbc.in', name: 'Lead', role: 'intern', internId: 'i-lead', clientId: null, status: 'active', accessClientIds: ['eng-a'] };

  beforeEach(() => {
    vi.stubEnv('AUTH_SECRET', 'guard-test-secret');
    systemIsSessionActive.mockResolvedValue(true);
    // The real admin's profile and access role, then the viewed person's profile and access role.
    const queue = [[profileRow], [], [leadRow], []];
    vi.spyOn(chain, 'limit').mockImplementation(() => Promise.resolve((queue.shift() ?? []) as never));
    cookieJar = { vcfo_view_as: signViewAs({ by: ME, target: LEAD, role: 'intern' }).value };
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("reads as the viewed person, with their client limit, and names the admin", async () => {
    requestHeaders = { 'x-vcfo-path': '/api/engagements', 'x-vcfo-method': 'GET' };
    const g = await requireAuth();
    expect(g.ok).toBe(true);
    if (g.ok) {
      expect(g.ctx).toMatchObject({ userId: LEAD, role: 'intern', internId: 'i-lead', clientScope: ['eng-a'] });
      expect(g.ctx.viewAs).toMatchObject({ userId: ME, role: 'admin' });
    }
    // Last seen stays the admin's own.
    expect(systemTouchLastSeen).toHaveBeenCalledWith(ME, SID);
  });

  it('refuses every write while viewing', async () => {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      clearGuardLookups();
      const queue = [[profileRow], [], [leadRow], []];
      vi.spyOn(chain, 'limit').mockImplementation(() => Promise.resolve((queue.shift() ?? []) as never));
      requestHeaders = { 'x-vcfo-path': '/api/tasks', 'x-vcfo-method': method };
      expect(await requireAuth()).toEqual({ ok: false, status: 403, error: 'view_as_read_only' });
    }
  });

  it('gives the view-as routes the admin themselves', async () => {
    requestHeaders = { 'x-vcfo-path': '/api/access/view-as', 'x-vcfo-method': 'DELETE' };
    const g = await requireRealAdmin();
    expect(g.ok).toBe(true);
    if (g.ok) {
      expect(g.ctx.userId).toBe(ME);
      expect(g.ctx.viewAs).toBeUndefined();
    }
  });

  it('ignores a cookie made for another admin or changed by hand', async () => {
    cookieJar = { vcfo_view_as: signViewAs({ by: 'someone-else', target: LEAD, role: 'intern' }).value };
    const g = await requireAuth();
    expect(g.ok && g.ctx.userId).toBe(ME);
    clearGuardLookups();
    const queue = [[profileRow], []];
    vi.spyOn(chain, 'limit').mockImplementation(() => Promise.resolve((queue.shift() ?? []) as never));
    cookieJar = { vcfo_view_as: `${cookieJar.vcfo_view_as.split('.')[0]}.bad` };
    const g2 = await requireAuth();
    expect(g2.ok && g2.ctx.userId).toBe(ME);
  });

  it('never swaps for a person who is not a firm admin', async () => {
    profileRow = { ...profileRow, role: 'manager' };
    sessionUser = { ...sessionUser, role: 'manager' };
    const queue = [[profileRow], [], [leadRow], []];
    vi.spyOn(chain, 'limit').mockImplementation(() => Promise.resolve((queue.shift() ?? []) as never));
    const g = await requireAuth();
    expect(g.ok && g.ctx.userId).toBe(ME);
  });

  it('ends the view when the viewed person is no longer active', async () => {
    const queue = [[profileRow], [], [{ ...leadRow, status: 'disabled' }], []];
    vi.spyOn(chain, 'limit').mockImplementation(() => Promise.resolve((queue.shift() ?? []) as never));
    const g = await requireAuth();
    expect(g.ok && g.ctx.userId).toBe(ME);
  });
});

describe('systemTokenContext (the MCP sign-in)', () => {
  beforeEach(() => {
    systemIsSessionActive.mockResolvedValue(true);
  });

  it('reads the person with their keys, scope and device row', async () => {
    profileRow = { id: ME, email: 'me@sbc.in', name: 'Me', role: 'manager', internId: null, clientId: null, status: 'active', keys: ['ask.view'], accessClientIds: ['e-1'] };
    const ctx = await systemTokenContext(ME, SID);
    expect(ctx).toMatchObject({ userId: ME, role: 'manager', sessionId: SID, access: ['ask.view'], clientScope: ['e-1'] });
    expect(systemIsSessionActive).toHaveBeenCalledWith(SID, ME);
  });

  it('refuses a revoked device row, a bad id, and a person who must change the password', async () => {
    systemIsSessionActive.mockResolvedValue(false);
    expect(await systemTokenContext(ME, SID)).toBeNull();
    clearGuardLookups();
    systemIsSessionActive.mockResolvedValue(true);
    expect(await systemTokenContext('not-a-uuid')).toBeNull();
    expect(await systemTokenContext(ME, 'not-a-uuid')).toBeNull();
    profileRow = { ...profileRow, mustChangePassword: true };
    expect(await systemTokenContext(ME)).toBeNull();
  });

  it('refuses partners, developers, demo logins and inactive people (mayUseLink refuses clients)', async () => {
    for (const over of [{ role: 'partner' }, { role: 'developer' }, { isDemo: true }, { status: 'disabled' }, { role: 'intern', internId: null }]) {
      clearGuardLookups();
      profileRow = { id: ME, email: 'me@sbc.in', name: 'Me', role: 'admin', internId: null, clientId: null, status: 'active', ...over };
      expect(await systemTokenContext(ME)).toBeNull();
    }
  });
});
