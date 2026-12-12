// @vitest-environment node
import { createHash, randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

/**
 * The MCP sign-in end to end, through the real routes and the consent page, with the official MCP
 * client: register → consent page → Allow → token → tools/list → refresh → revoke → refused. Fakes
 * stand in for the database, the browser session and the tools; no network.
 */

vi.mock('server-only', () => ({}));

const ME = '11111111-1111-4111-8111-111111111111';
const ASHA = { userId: ME, email: 'asha@sbc.test', name: 'Asha Rao', role: 'manager' as const, access: ['ask.view'], clientScope: ['e-1'] };
const live = new Map<string, string>();
let browser: { ok: true; ctx: typeof ASHA } | { ok: false; status: 401 | 403; error: string };

vi.mock('@/auth/guards', () => ({
  requireAuth: async () => browser,
  systemTokenContext: async (userId: string, sid?: string) => {
    if (userId !== ME) return null;
    if (sid !== undefined && live.get(sid) !== userId) return null;
    return { ...ASHA, ...(sid ? { sessionId: sid } : {}) };
  },
}));
const createSession = vi.fn(async (input: { userId: string; userAgent: string }) => {
  const sid = randomUUID();
  live.set(sid, input.userId);
  return sid;
});
vi.mock('@/db/repositories/user-sessions', () => ({
  systemCreateUserSession: (input: { userId: string; userAgent: string }) => createSession(input),
  systemRevokeSession: async (sid: string, userId: string) => {
    if (live.get(sid) === userId) live.delete(sid);
  },
}));
const audit = vi.fn(async () => undefined);
vi.mock('@/db/repositories/audit-events', () => ({ recordAuditEvent: (...a: unknown[]) => audit(...(a as [])) }));
vi.mock('@/lib/secrets/app-secrets', () => ({ firmOsMcpToken: { get: async () => undefined } }));
vi.mock('next/navigation', () => ({
  redirect: (location: string) => {
    throw Object.assign(new Error('NEXT_REDIRECT'), { location });
  },
}));

const fakeServer = {
  tools: [{ name: 'getClientSnapshot', description: 'One client', inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true } }],
  call: vi.fn(async () => ({ text: '{}', isError: false })),
};
const linkServerFor = vi.fn(async () => fakeServer);
vi.mock('@/lib/firm-os-link/server-tools', () => ({
  resolveActor: vi.fn(),
  linkServerFor: (...a: unknown[]) => linkServerFor(...(a as [])),
}));

vi.stubEnv('AUTH_SECRET', 'flow-test-secret-flow-test-secret-1');
vi.stubEnv('SITE_URL', 'https://vcfo.test');

const register = await import('../../app/api/oauth/register/route');
const token = await import('../../app/api/oauth/token/route');
const revoke = await import('../../app/api/oauth/revoke/route');
const authorize = await import('../../app/api/oauth/authorize/route');
const mcp = await import('../../app/api/mcp/route');
const { default: AuthorizePage } = await import('../../app/oauth/authorize/page');
const prm = await import('../../app/.well-known/oauth-protected-resource/[[...path]]/route');
const asm = await import('../../app/.well-known/oauth-authorization-server/[[...path]]/route');

const ORIGIN = 'https://vcfo.test';
const CB = 'https://claude.ai/api/mcp/auth_callback';
const VERIFIER = 'verifier-verifier-verifier-verifier-verifier-1';
const CHALLENGE = createHash('sha256').update(VERIFIER).digest('base64url');

const form = (url: string, fields: Record<string, string>) =>
  new Request(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields).toString() });

async function registerClaude(): Promise<string> {
  const res = await register.POST(new Request(`${ORIGIN}/api/oauth/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client_name: 'Claude', redirect_uris: [CB] }) }));
  expect(res.status).toBe(201);
  const body = await res.json();
  expect(body).toMatchObject({ client_name: 'Claude', redirect_uris: [CB], token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] });
  expect(typeof body.client_id_issued_at).toBe('number');
  return body.client_id;
}

const authorizeQuery = (clientId: string) => ({
  response_type: 'code',
  client_id: clientId,
  redirect_uri: CB,
  code_challenge: CHALLENGE,
  code_challenge_method: 'S256',
  state: 'state-123',
  scope: 'mcp',
  resource: `${ORIGIN}/api/mcp`,
});

/** Opens the consent page as the signed-in browser and reads the hidden fields of its form. */
async function consentForm(clientId: string): Promise<Record<string, string>> {
  const html = renderToStaticMarkup(await AuthorizePage({ searchParams: Promise.resolve(authorizeQuery(clientId)) }));
  expect(html).toContain('Claude wants to use VCFO Suite as you');
  expect(html).toContain('Asha Rao');
  const fields: Record<string, string> = {};
  for (const m of html.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)"/g)) fields[m[1]!] = m[2]!.replace(/&amp;/g, '&');
  return fields;
}

async function signInCode(clientId: string): Promise<string> {
  const fields = await consentForm(clientId);
  const res = await authorize.POST(form(`${ORIGIN}/api/oauth/authorize`, { ...fields, action: 'allow' }));
  expect(res.status).toBe(303);
  const back = new URL(res.headers.get('location')!);
  expect(`${back.origin}${back.pathname}`).toBe(CB);
  expect(back.searchParams.get('state')).toBe('state-123');
  expect(back.searchParams.get('iss')).toBe(ORIGIN);
  return back.searchParams.get('code')!;
}

const mcpFetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const req = new Request(input, init);
  return req.method === 'POST' ? mcp.POST(req) : mcp.GET();
};

const rawMcp = (bearer: string) =>
  mcp.POST(new Request(`${ORIGIN}/api/mcp`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${bearer}` }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }) }));

beforeEach(() => {
  live.clear();
  browser = { ok: true, ctx: ASHA };
  vi.stubEnv('FIRM_OS_MCP_TOKEN', '');
  vi.stubEnv('FIRM_OS_MCP_OFF', '');
  vi.stubEnv('MCP_OAUTH_OFF', '');
  vi.stubEnv('MCP_OAUTH_ISSUER', '');
  createSession.mockClear();
  linkServerFor.mockClear();
  audit.mockClear();
});

describe('MCP sign-in, end to end', () => {
  it('register → consent → code → token → tools/list → refresh → revoke → refused', async () => {
    // Discovery, as a client does it after the first 401.
    const first = await rawMcp('nothing');
    expect(first.status).toBe(401);
    expect(first.headers.get('www-authenticate')).toContain(`resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource"`);
    expect(await prm.GET().json()).toMatchObject({ resource: `${ORIGIN}/api/mcp`, authorization_servers: [ORIGIN] });
    expect(await asm.GET().json()).toMatchObject({ issuer: ORIGIN, registration_endpoint: `${ORIGIN}/api/oauth/register` });

    const clientId = await registerClaude();
    const code = await signInCode(clientId);

    const tokenRes = await token.POST(form(`${ORIGIN}/api/oauth/token`, { grant_type: 'authorization_code', code, redirect_uri: CB, client_id: clientId, code_verifier: VERIFIER, resource: `${ORIGIN}/api/mcp` }));
    expect(tokenRes.status).toBe(200);
    expect(tokenRes.headers.get('cache-control')).toBe('no-store');
    const tokens = await tokenRes.json();
    expect(tokens).toMatchObject({ token_type: 'Bearer', expires_in: 3600, scope: 'mcp' });
    expect(createSession).toHaveBeenCalledWith({ userId: ME, userAgent: 'MCP connector: Claude' });
    expect(audit).toHaveBeenCalledWith(expect.objectContaining({ userId: ME }), expect.objectContaining({ action: 'firm_os.mcp.connected', metadata: { client: 'Claude', via: 'oauth' } }));
    const claims = JSON.parse(Buffer.from(tokens.access_token.split('.')[1], 'base64url').toString());
    expect(claims).toMatchObject({ iss: ORIGIN, aud: `${ORIGIN}/api/mcp`, sub: ME, cid: 'Claude', email: 'asha@sbc.test', name: 'Asha Rao', scope: 'mcp', typ: 'at' });

    // The official MCP client, with the access token.
    const transport = new StreamableHTTPClientTransport(new URL(`${ORIGIN}/api/mcp`), {
      fetch: mcpFetch as typeof fetch,
      requestInit: { headers: { authorization: `Bearer ${tokens.access_token}` } },
    });
    const client = new Client({ name: 'claude', version: '1.0.0' });
    await client.connect(transport);
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toEqual(['getClientSnapshot']);
    expect(linkServerFor).toHaveBeenCalledWith(expect.objectContaining({ userId: ME, clientScope: ['e-1'], sessionId: claims.sid }), 'oauth', expect.anything());
    await client.close();

    // Refresh keeps the same device row.
    const refreshed = await (await token.POST(form(`${ORIGIN}/api/oauth/token`, { grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: clientId }))).json();
    expect(refreshed.access_token).toBeTruthy();
    expect(JSON.parse(Buffer.from(refreshed.access_token.split('.')[1], 'base64url').toString()).sid).toBe(claims.sid);
    expect((await rawMcp(refreshed.access_token)).status).toBe(200);

    // Revoke ends the device row: both tokens stop at once.
    const rev = await revoke.POST(form(`${ORIGIN}/api/oauth/revoke`, { token: tokens.refresh_token }));
    expect(rev.status).toBe(200);
    expect(live.size).toBe(0);
    expect((await rawMcp(refreshed.access_token)).status).toBe(401);
    const again = await token.POST(form(`${ORIGIN}/api/oauth/token`, { grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: clientId }));
    expect(await again.json()).toMatchObject({ error: 'invalid_grant' });
  });

  it('a code is not an access token, and a wrong verifier gets nothing', async () => {
    const clientId = await registerClaude();
    const code = await signInCode(clientId);
    expect((await rawMcp(code)).status).toBe(401);
    const bad = await token.POST(form(`${ORIGIN}/api/oauth/token`, { grant_type: 'authorization_code', code, redirect_uri: CB, client_id: clientId, code_verifier: 'x'.repeat(50) }));
    expect(bad.status).toBe(400);
    expect(await bad.json()).toMatchObject({ error: 'invalid_grant' });
    expect(createSession).not.toHaveBeenCalled();
  });

  it('an expired code fails', async () => {
    const clientId = await registerClaude();
    const code = await signInCode(clientId);
    vi.useFakeTimers({ now: Date.now() + 121_000, toFake: ['Date'] });
    try {
      const res = await token.POST(form(`${ORIGIN}/api/oauth/token`, { grant_type: 'authorization_code', code, redirect_uri: CB, client_id: clientId, code_verifier: VERIFIER }));
      expect(await res.json()).toMatchObject({ error: 'invalid_grant' });
    } finally {
      vi.useRealTimers();
    }
  });

  it('an unregistered callback gets an error page and never a redirect, on the page and on Allow', async () => {
    const clientId = await registerClaude();
    const html = renderToStaticMarkup(await AuthorizePage({ searchParams: Promise.resolve({ ...authorizeQuery(clientId), redirect_uri: 'https://evil.test/cb' }) }));
    expect(html).toContain('This connection does not work');
    const fields = await consentForm(clientId);
    const res = await authorize.POST(form(`${ORIGIN}/api/oauth/authorize`, { ...fields, redirect_uri: 'https://evil.test/cb', action: 'allow' }));
    expect(res.status).toBe(400);
    expect(res.headers.get('location')).toBeNull();
  });

  it('a forged client id is refused everywhere', async () => {
    const forged = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.' + Buffer.from(JSON.stringify({ n: 'Evil', r: ['https://evil.test/cb'], typ: 'client', iat: 1 })).toString('base64url') + '.AAAA';
    const html = renderToStaticMarkup(await AuthorizePage({ searchParams: Promise.resolve({ ...authorizeQuery(forged), redirect_uri: 'https://evil.test/cb' }) }));
    expect(html).toContain('This connection does not work');
    const res = await token.POST(form(`${ORIGIN}/api/oauth/token`, { grant_type: 'authorization_code', code: 'x', redirect_uri: 'https://evil.test/cb', client_id: forged, code_verifier: VERIFIER }));
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ error: 'invalid_client' });
  });

  it('Cancel sends access_denied back; a consent token from another person or request fails', async () => {
    const clientId = await registerClaude();
    const fields = await consentForm(clientId);
    const cancel = await authorize.POST(form(`${ORIGIN}/api/oauth/authorize`, { ...fields, action: 'cancel' }));
    expect(cancel.status).toBe(303);
    expect(new URL(cancel.headers.get('location')!).searchParams.get('error')).toBe('access_denied');
    const tampered = await authorize.POST(form(`${ORIGIN}/api/oauth/authorize`, { ...fields, state: 'other', action: 'allow' }));
    expect(tampered.status).toBe(400);
    browser = { ok: true, ctx: { ...ASHA, userId: '99999999-9999-4999-8999-999999999999' } };
    expect((await authorize.POST(form(`${ORIGIN}/api/oauth/authorize`, { ...fields, action: 'allow' }))).status).toBe(400);
  });

  it('sends a signed-out person to the login with the page as next, and refuses a client login', async () => {
    const clientId = await registerClaude();
    browser = { ok: false, status: 401, error: 'Not authenticated' };
    const err = await AuthorizePage({ searchParams: Promise.resolve(authorizeQuery(clientId)) }).catch((e) => e);
    const next = new URL(err.location, ORIGIN).searchParams.get('next')!;
    expect(next.startsWith('/oauth/authorize?response_type=code&client_id=')).toBe(true);
    const { postLoginPath } = await import('@/lib/auth-routes');
    expect(postLoginPath('manager', next)).toBe(next);

    browser = { ok: true, ctx: { ...ASHA, role: 'client' as never, access: undefined as never } };
    const html = renderToStaticMarkup(await AuthorizePage({ searchParams: Promise.resolve(authorizeQuery(clientId)) }));
    expect(html).toContain('This login cannot connect apps');
    const fields = { ...authorizeQuery(clientId), consent: 'x', action: 'allow' };
    expect((await authorize.POST(form(`${ORIGIN}/api/oauth/authorize`, fields))).status).toBe(403);
  });

  it('is hidden when switched off', async () => {
    vi.stubEnv('MCP_OAUTH_OFF', '1');
    expect(prm.GET().status).toBe(404);
    expect((await register.POST(new Request(`${ORIGIN}/api/oauth/register`, { method: 'POST', body: '{}' }))).status).toBe(404);
    expect((await rawMcp('x')).status).toBe(404);
  });

  it('answers CORS preflight on the public endpoints and refuses big or odd bodies', async () => {
    const pre = token.OPTIONS();
    expect(pre.status).toBe(204);
    expect(pre.headers.get('access-control-allow-origin')).toBe('*');
    const big = await register.POST(new Request(`${ORIGIN}/api/oauth/register`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: 'x'.repeat(17_000) }));
    expect(big.status).toBe(413);
    const xml = await token.POST(new Request(`${ORIGIN}/api/oauth/token`, { method: 'POST', headers: { 'content-type': 'text/xml' }, body: '<a/>' }));
    expect(xml.status).toBe(415);
    const dup = await token.POST(new Request(`${ORIGIN}/api/oauth/token`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'grant_type=a&grant_type=b' }));
    expect(dup.status).toBe(400);
    expect((await revoke.POST(form(`${ORIGIN}/api/oauth/revoke`, { token: 'junk' }))).status).toBe(200);
  });
});
