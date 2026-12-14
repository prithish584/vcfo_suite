// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

/**
 * POST /api/mcp end to end with the official MCP client, over a fake fetch that calls the route:
 * no network and no database. The tools behind it are fakes; `link-tools.test.ts` covers them.
 */

vi.mock('server-only', () => ({}));

const KEY = 'firm-os-test-key-0123456789abcdefghij';
const secret = { get: vi.fn(async () => KEY) };
vi.mock('@/lib/secrets/app-secrets', () => ({ firmOsMcpToken: secret }));

const resolveActor = vi.fn();
const linkServerFor = vi.fn();
vi.mock('@/lib/firm-os-link/server-tools', () => ({
  resolveActor: (...a: unknown[]) => resolveActor(...a),
  linkServerFor: (...a: unknown[]) => linkServerFor(...a),
}));

const accessTokenContext = vi.fn();
vi.mock('@/lib/mcp-oauth/server', async () => {
  const { readMcpOAuthConfig } = await import('@/lib/mcp-oauth/config');
  return {
    mcpOAuthConfig: () => readMcpOAuthConfig(process.env, 'https://vcfo.test'),
    accessTokenContext: (...a: unknown[]) => accessTokenContext(...a),
  };
});

const { POST, GET } = await import('../../app/api/mcp/route');

const ASHA = { userId: 'p-1', email: 'asha@sbc.test', name: 'Asha', role: 'manager' };
const fakeServer = {
  tools: [{ name: 'getClientSnapshot', description: 'One client', inputSchema: { type: 'object', properties: { client: { type: 'string' } } }, annotations: { readOnlyHint: true } }],
  call: vi.fn(async (_name: string, args: Record<string, unknown>) => ({ text: JSON.stringify({ company: args.client, gst: 'Active' }), isError: false })),
};

/** fetch that hands every request to the route, as Next would. */
const routeFetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const req = new Request(input, init);
  if (req.method === 'POST') return POST(req);
  if (req.method === 'GET') return GET();
  return new Response(null, { status: 405 });
};

const post = (body: unknown, headers: Record<string, string> = {}) =>
  POST(new Request('https://vcfo.test/api/mcp', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${KEY}`, ...headers }, body: JSON.stringify(body) }));

beforeEach(() => {
  vi.stubEnv('FIRM_OS_MCP_TOKEN', KEY);
  vi.stubEnv('FIRM_OS_MCP_OFF', '');
  vi.stubEnv('MCP_OAUTH_OFF', '');
  accessTokenContext.mockReset().mockResolvedValue(null);
  resolveActor.mockReset().mockResolvedValue({ ok: true, ctx: ASHA, via: 'person' });
  linkServerFor.mockReset().mockResolvedValue(fakeServer);
});

describe('POST /api/mcp', () => {
  it('works with the official MCP client: connect, list, call, as the person Firm OS names', async () => {
    const transport = new StreamableHTTPClientTransport(new URL('https://vcfo.test/api/mcp'), {
      fetch: routeFetch as typeof fetch,
      requestInit: { headers: { authorization: `Bearer ${KEY}`, 'x-vcfo-acting-user': 'Asha@SBC.test' } },
    });
    const client = new Client({ name: 'sbc-firm-os', version: '1.0.0' });
    await client.connect(transport);
    expect(client.getServerVersion()?.name).toBe('vcfo-suite');
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toEqual(['getClientSnapshot']);
    expect(tools[0]!.annotations?.readOnlyHint).toBe(true);
    const result = await client.callTool({ name: 'getClientSnapshot', arguments: { client: 'Kestrel' } });
    expect(result.content).toEqual([{ type: 'text', text: '{"company":"Kestrel","gst":"Active"}' }]);
    expect(resolveActor).toHaveBeenCalledWith('asha@sbc.test', expect.objectContaining({ ready: true }));
    await client.close();
  });

  it('is hidden (404) when the sign-in is off and no key is set, and when switched off', async () => {
    vi.stubEnv('FIRM_OS_MCP_TOKEN', '');
    vi.stubEnv('MCP_OAUTH_OFF', '1');
    expect((await post({ jsonrpc: '2.0', id: 1, method: 'ping' })).status).toBe(404);
    vi.stubEnv('MCP_OAUTH_OFF', '');
    vi.stubEnv('FIRM_OS_MCP_TOKEN', KEY);
    vi.stubEnv('FIRM_OS_MCP_OFF', '1');
    expect((await post({ jsonrpc: '2.0', id: 1, method: 'ping' })).status).toBe(404);
  });

  it('refuses a wrong or missing key with 401, points to the sign-in, and runs nothing', async () => {
    const wrong = await post({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, { authorization: 'Bearer wrong-key-wrong-key-wrong-key-wrong' });
    expect(wrong.status).toBe(401);
    expect(wrong.headers.get('www-authenticate')).toBe('Bearer resource_metadata="https://vcfo.test/.well-known/oauth-protected-resource", scope="mcp"');
    const none = await POST(new Request('https://vcfo.test/api/mcp', { method: 'POST', body: '{}' }));
    expect(none.status).toBe(401);
    expect(resolveActor).not.toHaveBeenCalled();
    expect(linkServerFor).not.toHaveBeenCalled();
  });

  it('with no key set, answers 401 with the sign-in challenge instead of hiding', async () => {
    vi.stubEnv('FIRM_OS_MCP_TOKEN', '');
    const res = await POST(new Request('https://vcfo.test/api/mcp', { method: 'POST', body: '{}' }));
    expect(res.status).toBe(401);
    expect(res.headers.get('www-authenticate')).toMatch(/^Bearer resource_metadata="https:\/\/vcfo\.test\/\.well-known\/oauth-protected-resource"/);
    vi.stubEnv('MCP_OAUTH_OFF', '1');
    vi.stubEnv('FIRM_OS_MCP_TOKEN', KEY);
    const keyOnly = await post({}, { authorization: 'Bearer nope' });
    expect(keyOnly.headers.get('www-authenticate')).toBe('Bearer realm="vcfo-suite"');
  });

  it('acts as the signed-in person for a sign-in access token, and ignores X-VCFO-Acting-User', async () => {
    vi.stubEnv('FIRM_OS_MCP_TOKEN', '');
    accessTokenContext.mockResolvedValue(ASHA);
    const res = await post({ jsonrpc: '2.0', id: 3, method: 'tools/list' }, { authorization: 'Bearer signed-in-token', 'x-vcfo-acting-user': 'boss@sbc.test' });
    expect(res.status).toBe(200);
    expect(accessTokenContext).toHaveBeenCalledWith('signed-in-token');
    expect(linkServerFor).toHaveBeenCalledWith(ASHA, 'oauth', expect.objectContaining({ off: false }));
    expect(resolveActor).not.toHaveBeenCalled();
  });

  it('refuses with 403 when nobody with a staff login is asking', async () => {
    resolveActor.mockResolvedValue({ ok: false, reason: 'not_staff' });
    const res = await post({ jsonrpc: '2.0', id: 7, method: 'tools/list' }, { 'x-vcfo-acting-user': 'client@outside.test' });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ id: 7, error: { message: expect.stringMatching(/no active staff login/) } });
    expect(linkServerFor).not.toHaveBeenCalled();
  });

  it('answers a notification with 202, and refuses bad JSON and batches', async () => {
    expect((await post({ jsonrpc: '2.0', method: 'notifications/initialized' })).status).toBe(202);
    const bad = await POST(new Request('https://vcfo.test/api/mcp', { method: 'POST', headers: { authorization: `Bearer ${KEY}` }, body: '{not json' }));
    expect(bad.status).toBe(400);
    expect((await post([{ jsonrpc: '2.0', id: 1, method: 'ping' }])).status).toBe(400);
  });

  it('offers no event stream on GET', () => {
    expect(GET().status).toBe(405);
  });
});
