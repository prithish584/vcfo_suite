import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * GET /api/connections (fix_plan 4.2): each connector's state for staff, 403 for clients, and no
 * secret in the body. The route lives in app/api/connections/route.ts; vitest reads src/ only, so
 * the test sits beside the status reader it drives.
 */

const STAFF = new Set(['super_admin', 'admin', 'manager', 'intern']);
let role = 'intern';
const requireStaff = vi.fn(async () =>
  STAFF.has(role) ? { ok: true, ctx: { userId: `u-${role}`, email: `${role}@x`, name: role, role } } : { ok: false, status: 403, error: 'forbidden' },
);
vi.mock('@/auth/guards', () => ({ requireStaff: () => requireStaff() }));

const getFirmConnection = vi.fn();
vi.mock('@/db/repositories/integrations', () => ({ getFirmConnection: (...a: unknown[]) => getFirmConnection(...a) }));
const getOutlookStatus = vi.fn();
vi.mock('@/db/repositories/outlook-connections', () => ({ getOutlookStatus: (...a: unknown[]) => getOutlookStatus(...a) }));
const tallyConnectorSummary = vi.fn();
vi.mock('@/db/repositories/receivables', () => ({ tallyConnectorSummary: (...a: unknown[]) => tallyConnectorSummary(...a) }));
const gstzenGate = vi.fn();
vi.mock('@/lib/gstzen/gate', () => ({ gstzenGate: (...a: unknown[]) => gstzenGate(...a) }));
let zohoOn = true;
let outlookOn = true;
vi.mock('@/lib/integrations/zoho/oauth', () => ({ zohoConfigured: () => zohoOn }));
vi.mock('@/lib/outlook/oauth', () => ({ outlookConfigured: () => outlookOn }));

const { GET } = await import('../../../app/api/connections/route');

type Row = { id: string; state: string; scope: string; lastUsedAt: string | null; lastError: string | null; connectHref: string | null; disconnect: { href: string; method: string } | null; detail: string | null };

async function rows(): Promise<{ status: number; body: string; byId: Record<string, Row> }> {
  const res = await GET();
  const body = await res.text();
  const json = JSON.parse(body) as { connections?: Row[] };
  return { status: res.status, body, byId: Object.fromEntries((json.connections ?? []).map((r) => [r.id, r])) };
}

const SECRETS = {
  RESEND_API_KEY: 're_secret_resend_key',
  WEB_SEARCH_API_KEY: 'tvly-secret-search-key',
  DOUBLETICK_API_KEY: 'dt-secret-key',
};

beforeEach(() => {
  vi.clearAllMocks();
  role = 'intern';
  zohoOn = true;
  outlookOn = true;
  getOutlookStatus.mockResolvedValue({ connected: true, msEmail: 'lead@firm.in', signatureEnabled: false, signatureText: null, filesEnabled: true });
  getFirmConnection.mockResolvedValue({
    id: 'c1',
    status: 'active',
    location: 'in',
    lastError: null,
    lastUsedAt: new Date('2026-12-01T09:00:00Z'),
    refreshTokenEnc: 'sealed-refresh-token',
    accessTokenEnc: 'sealed-access-token',
  });
  tallyConnectorSummary.mockResolvedValue({ paired: 1, online: 1, lastSeenAt: '2026-12-01T10:00:00.000Z' });
  gstzenGate.mockResolvedValue({ open: true });
  vi.stubEnv('GSTZEN_USERNAME', 'firm-login');
  vi.stubEnv('GSTZEN_PASSWORD', 'gstzen-secret-password');
  vi.stubEnv('EMAIL_PROVIDER', 'resend');
  vi.stubEnv('EMAIL_FROM', 'VCFO <noreply@firm.in>');
  vi.stubEnv('RESEND_API_KEY', SECRETS.RESEND_API_KEY);
  vi.stubEnv('WEB_SEARCH_API_KEY', SECRETS.WEB_SEARCH_API_KEY);
  vi.stubEnv('WHATSAPP_ENABLED', 'true');
  vi.stubEnv('WHATSAPP_PROVIDER', 'doubletick');
  vi.stubEnv('DOUBLETICK_API_KEY', SECRETS.DOUBLETICK_API_KEY);
  vi.stubEnv('DOUBLETICK_FROM_NUMBER', '919800000000');
});

afterEach(() => vi.unstubAllEnvs());

describe('GET /api/connections', () => {
  it('lists all eight connectors for an intern, each with its state', async () => {
    const { status, byId } = await rows();
    expect(status).toBe(200);
    expect(Object.keys(byId)).toEqual(['microsoft365', 'zoho', 'zoho_mcp', 'gstzen', 'tally', 'whatsapp', 'email', 'web_search']);
    expect(byId.microsoft365).toMatchObject({ state: 'connected', scope: 'you', detail: 'lead@firm.in', connectHref: '/api/outlook/connect', disconnect: { href: '/api/outlook/disconnect', method: 'DELETE' } });
    expect(byId.zoho).toMatchObject({ state: 'connected', scope: 'firm', lastUsedAt: '2026-12-01T09:00:00.000Z', connectHref: '/api/integrations/zoho/connect?return=connections', disconnect: { href: '/api/integrations/zoho/disconnect', method: 'POST' } });
    expect(byId.zoho_mcp.state).toBe('not_connected');
    expect(byId.gstzen.state).toBe('connected');
    expect(byId.tally).toMatchObject({ state: 'connected', lastUsedAt: '2026-12-01T10:00:00.000Z', connectHref: '/receivables/manager' });
    expect(byId.whatsapp.state).toBe('connected');
    expect(byId.email).toMatchObject({ state: 'connected', detail: 'Resend' });
    expect(byId.web_search.state).toBe('connected');
    expect(getFirmConnection).toHaveBeenCalledWith(expect.objectContaining({ userId: 'u-intern', role: 'intern' }));
  });

  it('shows off, failing and not set up connectors', async () => {
    getOutlookStatus.mockResolvedValue({ connected: false, signatureEnabled: false, signatureText: null, filesEnabled: false });
    getFirmConnection.mockResolvedValue({ id: 'c1', status: 'error', location: 'in', lastError: 'The Zoho sign-in was refused.', lastUsedAt: null });
    tallyConnectorSummary.mockResolvedValue({ paired: 0, online: 0, lastSeenAt: null });
    gstzenGate.mockResolvedValue({ open: false, status: 503, message: 'GSTZen is not set up for this deployment yet.' });
    vi.stubEnv('GSTZEN_USERNAME', '');
    vi.stubEnv('WHATSAPP_ENABLED', 'false');
    vi.stubEnv('RESEND_API_KEY', '');
    vi.stubEnv('WEB_SEARCH_API_KEY', '');
    const { byId } = await rows();
    expect(byId.microsoft365).toMatchObject({ state: 'not_connected', connectHref: '/api/outlook/connect', disconnect: null });
    expect(byId.zoho).toMatchObject({ state: 'error', lastError: 'The Zoho sign-in was refused.' });
    expect(byId.tally.state).toBe('not_connected');
    expect(byId.gstzen.state).toBe('not_set_up');
    expect(byId.whatsapp.state).toBe('not_set_up');
    expect(byId.email.state).toBe('not_set_up');
    expect(byId.web_search.state).toBe('not_connected');
  });

  it('shows GSTZen as switched off, with the reason, when the deployment has it but Settings > Agents does not', async () => {
    gstzenGate.mockResolvedValue({ open: false, status: 503, message: 'The GSTZen route is switched off for you in Settings > Agents.' });
    const { byId } = await rows();
    expect(byId.gstzen).toMatchObject({ state: 'not_connected', detail: 'The GSTZen route is switched off for you in Settings > Agents.', connectHref: null });
    role = 'admin';
    const admin = await rows();
    expect(admin.byId.gstzen.connectHref).toBe('/app/admin/agent-settings');
  });

  it('shows Zoho as not set up when the deployment has no Zoho app, and keeps going when one reader fails', async () => {
    zohoOn = false;
    tallyConnectorSummary.mockRejectedValue(new Error('db down'));
    const { status, byId } = await rows();
    expect(status).toBe(200);
    expect(byId.zoho.state).toBe('not_set_up');
    expect(getFirmConnection).not.toHaveBeenCalled();
    expect(byId.tally).toMatchObject({ state: 'error', lastError: 'The status could not be read just now.' });
    expect(byId.microsoft365.state).toBe('connected');
  });

  it('never puts a token, key or password in the body', async () => {
    const { body } = await rows();
    for (const secret of [...Object.values(SECRETS), 'gstzen-secret-password', 'sealed-refresh-token', 'sealed-access-token']) expect(body).not.toContain(secret);
    expect(body).not.toMatch(/token_enc|TokenEnc|apiKey|password/i);
  });

  it('refuses a client with 403 before any repository', async () => {
    role = 'client';
    const res = await GET();
    expect(res.status).toBe(403);
    expect(getFirmConnection).not.toHaveBeenCalled();
    expect(getOutlookStatus).not.toHaveBeenCalled();
    expect(tallyConnectorSummary).not.toHaveBeenCalled();
  });
});
