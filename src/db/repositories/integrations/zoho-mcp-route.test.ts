// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppRole, AuthContext } from '@/auth/guards';

/**
 * /api/integrations/zoho-mcp (ask-general 4.6): any staff role may read, connect and disconnect
 * (DECISIONS #3); a client is refused before the repository is called; a demo login cannot change
 * it; and no response carries the pasted URL path or the key.
 */

let caller: AuthContext | null = null;
vi.mock('@/auth/guards', () => ({
  requireAnyRole: async (...roles: AppRole[]) => {
    if (!caller) return { ok: false, status: 401, error: 'Unauthorized' };
    return roles.includes(caller.role) ? { ok: true, ctx: caller } : { ok: false, status: 403, error: 'Forbidden' };
  },
}));

class ZohoMcpInputError extends Error {
  readonly status = 400;
}
const saveZohoMcpConnection = vi.fn(async (_ctx: unknown, _input: { url: string; key: string | null }) => ({ id: 'row-1', host: 'books.zohomcp.in' }));
const disconnectZohoMcp = vi.fn(async (_ctx: unknown) => ({ disconnected: true }));
const getZohoMcpStatus = vi.fn(async (_ctx: unknown) => ({ connected: true, host: 'books.zohomcp.in', connectedAt: '2026-12-01T09:00:00.000Z', lastUsed: null, lastError: null }));
vi.mock('@/db/repositories/integrations', () => ({
  ZohoMcpInputError,
  saveZohoMcpConnection: (ctx: unknown, input: { url: string; key: string | null }) => saveZohoMcpConnection(ctx, input),
  disconnectZohoMcp: (ctx: unknown) => disconnectZohoMcp(ctx),
  getZohoMcpStatus: (ctx: unknown) => getZohoMcpStatus(ctx),
}));

const { GET, POST, DELETE } = await import('../../../../app/api/integrations/zoho-mcp/route');

const as = (role: AppRole, extra: Partial<AuthContext> = {}): AuthContext => ({ userId: `u-${role}`, email: `${role}@vcfo.local`, name: role, role, ...extra });
const post = (body: unknown) => POST(new Request('http://x/api/integrations/zoho-mcp', { method: 'POST', body: JSON.stringify(body) }));
const URL_WITH_KEY = 'https://books.zohomcp.in/mcp/abc-secret-path/message';

beforeEach(() => {
  vi.clearAllMocks();
  caller = as('intern');
});

describe('/api/integrations/zoho-mcp', () => {
  it('lets an intern connect, and answers with the host only', async () => {
    const res = await post({ url: URL_WITH_KEY, key: 'zk-secret' });
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ ok: true, host: 'books.zohomcp.in' });
    expect(text).not.toMatch(/abc-secret-path|zk-secret/);
    expect(saveZohoMcpConnection).toHaveBeenCalledWith(caller, { url: URL_WITH_KEY, key: 'zk-secret' });
  });

  it('refuses a client and a signed-out caller before the repository', async () => {
    caller = as('client');
    expect((await post({ url: URL_WITH_KEY })).status).toBe(403);
    expect((await GET()).status).toBe(403);
    expect((await DELETE()).status).toBe(403);
    caller = null;
    expect((await GET()).status).toBe(401);
    expect(saveZohoMcpConnection).not.toHaveBeenCalled();
    expect(getZohoMcpStatus).not.toHaveBeenCalled();
    expect(disconnectZohoMcp).not.toHaveBeenCalled();
  });

  it('refuses a demo login, an empty URL, and passes on a bad URL as 400', async () => {
    caller = as('admin', { demo: true });
    expect((await post({ url: URL_WITH_KEY })).status).toBe(403);
    caller = as('admin');
    expect((await post({ url: '  ' })).status).toBe(400);
    saveZohoMcpConnection.mockRejectedValueOnce(new ZohoMcpInputError('The Zoho MCP server URL must start with https://.'));
    const res = await post({ url: 'http://zoho.example/mcp' });
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'The Zoho MCP server URL must start with https://.' });
  });

  it('gives a manager the status and lets them disconnect', async () => {
    caller = as('manager');
    expect(await (await GET()).json()).toMatchObject({ connected: true, host: 'books.zohomcp.in' });
    expect(await (await DELETE()).json()).toEqual({ ok: true, disconnected: true });
  });
});
