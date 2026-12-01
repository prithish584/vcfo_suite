import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The Zoho routes (app/api/integrations/zoho/*) are open to any staff role and refuse clients
 * (loop/DECISIONS.md #3, fix_plan 4.1). The connect and disconnect go through the repository,
 * which writes the audit entry under the person's own name (integrations.test.ts proves the entry).
 */

const STAFF = new Set(['super_admin', 'admin', 'manager', 'intern']);
let role = 'intern';
const ctxOf = (r: string) => ({ userId: `u-${r}`, email: `${r}@x`, name: r, role: r });
const requireStaff = vi.fn(async () => (STAFF.has(role) ? { ok: true, ctx: ctxOf(role) } : { ok: false, status: 403, error: 'forbidden' }));
const requireAdmin = vi.fn(async () => ({ ok: false, status: 403, error: 'Requires admin role' }));
vi.mock('@/auth/guards', () => ({ requireStaff: () => requireStaff(), requireAdmin: () => requireAdmin() }));

const repo = {
  getFirmConnection: vi.fn(),
  latestFirmJob: vi.fn(async () => null),
  listFirmOrgs: vi.fn(async () => []),
  listFirmLinks: vi.fn(async () => []),
  disconnectFirmConnection: vi.fn(async () => ({ revokedAtZoho: true })),
  saveFirmConnection: vi.fn(async () => ({ id: 'c1' })),
  listMapTargetOptions: vi.fn(async () => []),
  acceptAllSuggested: vi.fn(async () => 2),
  decideLink: vi.fn(),
};
vi.mock('@/db/repositories/integrations', () => repo);
vi.mock('@/lib/integrations/zoho/run-discover', () => ({ queueZohoDiscover: vi.fn(async () => ({ jobId: 'j1' })) }));
vi.mock('@/lib/integrations/zoho/oauth', () => ({
  zohoConfigured: () => true,
  appsInScopes: () => [],
  createZohoState: (userId: string) => `state-${userId}`,
  parseZohoState: (state: string, userId: string) => state === `state-${userId}`,
  zohoAuthorizeUrl: (state: string) => `https://accounts.zoho.in/oauth/v2/auth?state=${state}`,
  trustedAccountsServer: (s: string) => s,
  exchangeZohoCode: vi.fn(async () => ({ access_token: 'a', refresh_token: 'r', api_domain: 'https://www.zohoapis.in', expires_in: 3600, scope: 'x' })),
}));
vi.mock('@/lib/site-url', () => ({ siteUrl: () => 'https://app.test' }));

const statusRoute = await import('../../../../app/api/integrations/zoho/route');
const connectRoute = await import('../../../../app/api/integrations/zoho/connect/route');
const callbackRoute = await import('../../../../app/api/integrations/zoho/callback/route');
const disconnectRoute = await import('../../../../app/api/integrations/zoho/disconnect/route');
const discoverRoute = await import('../../../../app/api/integrations/zoho/discover/route');
const linksRoute = await import('../../../../app/api/integrations/zoho/links/route');

beforeEach(() => {
  vi.clearAllMocks();
  role = 'intern';
  repo.getFirmConnection.mockResolvedValue(null);
});

const callback = (cookie: string) =>
  new Request('https://app.test/api/integrations/zoho/callback?code=abc&state=state-u-intern&location=in&accounts-server=https://accounts.zoho.in', { headers: { cookie } });

describe('Zoho routes for staff', () => {
  it('lets an intern read the status, start the connect and disconnect', async () => {
    expect((await statusRoute.GET()).status).toBe(200);
    const connect = await connectRoute.GET(new Request('https://app.test/api/integrations/zoho/connect?return=connections'));
    expect(connect.status).toBe(307);
    expect(connect.headers.get('location')).toContain('state=state-u-intern');
    expect(connect.headers.get('set-cookie')).toContain('vcfo_zoho_return=connections');
    const off = await disconnectRoute.POST();
    expect(off.status).toBe(200);
    expect(repo.disconnectFirmConnection).toHaveBeenCalledWith(expect.objectContaining({ userId: 'u-intern', role: 'intern' }));
    expect(requireAdmin).not.toHaveBeenCalled();
  });

  it('saves the connection as the intern and sends them back to Settings > Connections', async () => {
    const res = await callbackRoute.GET(callback('vcfo_zoho_oauth=state-u-intern'));
    expect(repo.saveFirmConnection).toHaveBeenCalledWith(expect.objectContaining({ userId: 'u-intern', role: 'intern' }), expect.objectContaining({ refreshToken: 'r' }));
    expect(res.headers.get('location')).toBe('https://app.test/app/lead/settings?tab=connections&zoho=connected');
  });

  it('lets a manager run discovery and decide links', async () => {
    role = 'manager';
    repo.getFirmConnection.mockResolvedValue({ id: 'c1' });
    expect((await discoverRoute.POST()).status).toBe(200);
    expect((await linksRoute.GET()).status).toBe(200);
    const post = new Request('https://app.test/api/integrations/zoho/links', { method: 'POST', body: JSON.stringify({ action: 'accept_all' }) });
    expect((await linksRoute.POST(post)).status).toBe(200);
  });

  it('refuses a client with 403 on every route, before the repository', async () => {
    role = 'client';
    expect((await statusRoute.GET()).status).toBe(403);
    expect((await connectRoute.GET(new Request('https://app.test/api/integrations/zoho/connect'))).status).toBe(403);
    expect((await disconnectRoute.POST()).status).toBe(403);
    expect((await discoverRoute.POST()).status).toBe(403);
    expect((await linksRoute.GET()).status).toBe(403);
    const redirect = await callbackRoute.GET(callback('vcfo_zoho_oauth=state-u-client'));
    expect(redirect.headers.get('location')).toContain('/login?zoho=error');
    expect(repo.getFirmConnection).not.toHaveBeenCalled();
    expect(repo.disconnectFirmConnection).not.toHaveBeenCalled();
    expect(repo.saveFirmConnection).not.toHaveBeenCalled();
  });
});
