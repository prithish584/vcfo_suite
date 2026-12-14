// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';

/**
 * GET and PUT /api/shell/sidebar/order: any signed-in person reads and writes only their own
 * order (the repository is keyed by the caller), and bad bodies are refused.
 */

let caller: AuthContext | null = null;
vi.mock('@/auth/guards', () => ({
  requireOwnAccount: async () => (caller ? { ok: true, ctx: caller } : { ok: false, status: 401, error: 'Unauthorized' }),
}));

const repo = { get: vi.fn(), set: vi.fn() };
vi.mock('@/db/repositories/sidebar-prefs', () => ({
  getOwnSidebarOrder: (...a: unknown[]) => repo.get(...a),
  setOwnSidebarOrder: (...a: unknown[]) => repo.set(...a),
}));

const { GET, PUT } = await import('../../../app/api/shell/sidebar/order/route');

const client: AuthContext = { userId: 'u-client', email: 'c@x.test', name: 'Client', role: 'client', clientId: 'c-1' };
const put = (body: unknown) =>
  PUT(new Request('http://x/api/shell/sidebar/order', { method: 'PUT', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }));

beforeEach(() => {
  vi.clearAllMocks();
  caller = client;
  repo.get.mockResolvedValue(['a', 'b']);
  repo.set.mockImplementation(async (_ctx: unknown, _s: unknown, order: string[] | null) => order);
});

describe('GET /api/shell/sidebar/order', () => {
  it('reads the caller’s own order for the asked sidebar', async () => {
    const res = await GET(new Request('http://x/api/shell/sidebar/order?surface=portal'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ order: ['a', 'b'] });
    expect(repo.get).toHaveBeenCalledWith(client, 'portal');
  });

  it('refuses an unknown sidebar and a signed-out caller', async () => {
    expect((await GET(new Request('http://x/api/shell/sidebar/order?surface=other'))).status).toBe(400);
    caller = null;
    expect((await GET(new Request('http://x/api/shell/sidebar/order'))).status).toBe(401);
  });
});

describe('PUT /api/shell/sidebar/order', () => {
  it('saves the caller’s order', async () => {
    const res = await put({ surface: 'staff', order: ['b', 'a'] });
    expect(res.status).toBe(200);
    expect(repo.set).toHaveBeenCalledWith(client, 'staff', ['b', 'a']);
  });

  it('resets with null', async () => {
    const res = await put({ surface: 'staff', order: null });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ order: null });
  });

  it('refuses a body that names another person or a bad order', async () => {
    expect((await put({ surface: 'staff', order: ['a'], userId: 'someone-else' })).status).toBe(400);
    expect((await put({ surface: 'staff', order: 'a' })).status).toBe(400);
    expect((await put({ surface: 'nope', order: ['a'] })).status).toBe(400);
    expect(repo.set).not.toHaveBeenCalled();
  });
});
