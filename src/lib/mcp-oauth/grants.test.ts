import { describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { registerClient } from './clients';
import { readMcpOAuthConfig } from './config';
import {
  ACCESS_TTL_S,
  CODE_TTL_S,
  checkAuthorize,
  consentMatches,
  issueCode,
  issueConsent,
  readAccessToken,
  revocableOf,
  tokenRequest,
  type AuthorizeRequest,
  type Params,
  type TokenPorts,
} from './grants';
import { keyringOf, signToken } from './jwt';

const ring = keyringOf(['secret-one-secret-one-secret-one-1']);
const config = readMcpOAuthConfig({}, 'https://vcfo.test');
const NOW = 1_800_000_000;
const CB = 'https://claude.ai/api/mcp/auth_callback';
const reg = registerClient(ring, { client_name: 'Claude', redirect_uris: [CB] }, NOW);
if (reg.ok === false) throw new Error('registration');
const client = reg.client;
const VERIFIER = 'a'.repeat(50);
const CHALLENGE = createHash('sha256').update(VERIFIER).digest('base64url');
const ASHA = { userId: '11111111-1111-4111-8111-111111111111', email: 'asha@sbc.test', name: 'Asha' };

const query = (over: Params = {}): Params => ({
  response_type: 'code',
  client_id: client.clientId,
  redirect_uri: CB,
  code_challenge: CHALLENGE,
  code_challenge_method: 'S256',
  state: 'st-1',
  ...over,
});

function request(): AuthorizeRequest {
  const c = checkAuthorize(ring, config, query(), NOW);
  if (c.kind !== 'ok') throw new Error(c.kind);
  return c.request;
}

function ports(over: Partial<TokenPorts> = {}, live = new Set<string>()): TokenPorts & { live: Set<string> } {
  let n = 0;
  return {
    ring,
    config,
    nowS: NOW,
    live,
    person: vi.fn(async (userId: string, sid?: string) => (userId === ASHA.userId && (!sid || live.has(sid)) ? ASHA : null)),
    createSession: vi.fn(async () => {
      const sid = `22222222-2222-4222-8222-00000000000${++n}`;
      live.add(sid);
      return sid;
    }),
    connected: vi.fn(async () => undefined),
    ...over,
  };
}

const codeFor = (nowS = NOW) => new URL(issueCode(ring, config, ASHA.userId, request(), nowS)).searchParams.get('code')!;

describe('the authorize request', () => {
  it('accepts a full PKCE request, with or without scope and resource', () => {
    expect(checkAuthorize(ring, config, query(), NOW).kind).toBe('ok');
    expect(checkAuthorize(ring, config, query({ scope: 'mcp', resource: 'https://vcfo.test/api/mcp' }), NOW).kind).toBe('ok');
  });

  it('never redirects for an unknown client or an unregistered callback', () => {
    expect(checkAuthorize(ring, config, query({ client_id: 'forged' }), NOW).kind).toBe('fatal');
    expect(checkAuthorize(ring, config, query({ redirect_uri: 'https://evil.test/cb' }), NOW).kind).toBe('fatal');
  });

  it('sends other mistakes back to the app with the state and issuer', () => {
    const errorOf = (over: Params) => {
      const c = checkAuthorize(ring, config, query(over), NOW);
      if (c.kind !== 'redirect') throw new Error(c.kind);
      const u = new URL(c.location);
      expect(u.origin + u.pathname).toBe(CB);
      expect(u.searchParams.get('state')).toBe('st-1');
      expect(u.searchParams.get('iss')).toBe('https://vcfo.test');
      return u.searchParams.get('error');
    };
    expect(errorOf({ response_type: 'token' })).toBe('unsupported_response_type');
    expect(errorOf({ code_challenge: undefined })).toBe('invalid_request');
    expect(errorOf({ code_challenge_method: 'plain' })).toBe('invalid_request');
    expect(errorOf({ resource: 'https://other.test/api/mcp' })).toBe('invalid_target');
    expect(errorOf({ scope: 'mcp admin' })).toBe('invalid_scope');
  });

  it('binds the consent token to the person and the exact request', () => {
    const r = request();
    const t = issueConsent(ring, ASHA.userId, r, NOW);
    expect(consentMatches(ring, t, ASHA.userId, r, NOW)).toBe(true);
    expect(consentMatches(ring, t, 'someone-else', r, NOW)).toBe(false);
    expect(consentMatches(ring, t, ASHA.userId, { ...r, state: 'other' }, NOW)).toBe(false);
    expect(consentMatches(ring, t, ASHA.userId, r, NOW + 601)).toBe(false);
  });
});

describe('the token endpoint', () => {
  it('trades a code for tokens once PKCE matches, and makes a device row', async () => {
    const p = ports();
    const reply = await tokenRequest(p, { grant_type: 'authorization_code', code: codeFor(), redirect_uri: CB, client_id: client.clientId, code_verifier: VERIFIER });
    expect(reply.status).toBe(200);
    expect(reply.body).toMatchObject({ token_type: 'Bearer', expires_in: ACCESS_TTL_S, scope: 'mcp' });
    expect(p.createSession).toHaveBeenCalledWith(ASHA.userId, 'Claude');
    expect(p.connected).toHaveBeenCalledWith(ASHA, 'Claude');
    const grant = readAccessToken(ring, config, reply.body.access_token as string, NOW);
    expect(grant).toEqual({ userId: ASHA.userId, sid: [...p.live][0], clientName: 'Claude' });
  });

  it('refuses a wrong verifier, an expired code, another callback or another client', async () => {
    const p = ports();
    const base = { grant_type: 'authorization_code', redirect_uri: CB, client_id: client.clientId, code_verifier: VERIFIER };
    expect((await tokenRequest(p, { ...base, code: codeFor(), code_verifier: 'b'.repeat(50) })).body.error).toBe('invalid_grant');
    expect((await tokenRequest(p, { ...base, code: codeFor(NOW - CODE_TTL_S) })).body.error).toBe('invalid_grant');
    expect((await tokenRequest(p, { ...base, code: codeFor(), redirect_uri: 'https://claude.ai/other' })).body.error).toBe('invalid_grant');
    const other = registerClient(ring, { redirect_uris: [CB] }, NOW + 1);
    if (other.ok === false) throw new Error('reg');
    expect((await tokenRequest(p, { ...base, code: codeFor(), client_id: other.client.clientId })).body.error).toBe('invalid_grant');
    expect(await tokenRequest(p, { ...base, code: codeFor(), client_id: 'forged' })).toMatchObject({ status: 401, body: { error: 'invalid_client' } });
    expect((await tokenRequest(p, { ...base, code: codeFor(), resource: 'https://other.test/api/mcp' })).body.error).toBe('invalid_target');
    expect((await tokenRequest(p, { ...base, grant_type: 'password' })).body.error).toBe('unsupported_grant_type');
    expect((await tokenRequest(p, { ...base, code: undefined })).body.error).toBe('invalid_request');
    expect(p.createSession).not.toHaveBeenCalled();
  });

  it('refuses a person who may no longer use the link', async () => {
    const p = ports({ person: vi.fn(async () => null) });
    const reply = await tokenRequest(p, { grant_type: 'authorization_code', code: codeFor(), redirect_uri: CB, client_id: client.clientId, code_verifier: VERIFIER });
    expect(reply.body.error).toBe('invalid_grant');
    expect(p.createSession).not.toHaveBeenCalled();
  });

  it('refreshes on the same device row until it is revoked', async () => {
    const p = ports();
    const first = await tokenRequest(p, { grant_type: 'authorization_code', code: codeFor(), redirect_uri: CB, client_id: client.clientId, code_verifier: VERIFIER });
    const refresh = first.body.refresh_token as string;
    const again = await tokenRequest(p, { grant_type: 'refresh_token', refresh_token: refresh, client_id: client.clientId });
    expect(again.status).toBe(200);
    expect(readAccessToken(ring, config, again.body.access_token as string, NOW)?.sid).toBe([...p.live][0]);
    expect(revocableOf(ring, refresh)).toEqual({ userId: ASHA.userId, sid: [...p.live][0] });
    p.live.clear();
    expect((await tokenRequest(p, { grant_type: 'refresh_token', refresh_token: refresh, client_id: client.clientId })).body.error).toBe('invalid_grant');
  });

  it('never accepts one kind of token as another', async () => {
    const p = ports();
    const code = codeFor();
    expect(readAccessToken(ring, config, code, NOW)).toBeNull();
    const first = await tokenRequest(p, { grant_type: 'authorization_code', code, redirect_uri: CB, client_id: client.clientId, code_verifier: VERIFIER });
    expect(readAccessToken(ring, config, first.body.refresh_token as string, NOW)).toBeNull();
    expect((await tokenRequest(p, { grant_type: 'refresh_token', refresh_token: first.body.access_token as string, client_id: client.clientId })).body.error).toBe('invalid_grant');
    expect((await tokenRequest(p, { grant_type: 'refresh_token', refresh_token: code, client_id: client.clientId })).body.error).toBe('invalid_grant');
  });

  it('reads an access token only for this endpoint, and not after it expires', () => {
    const t = signToken(ring, 'at', { iss: config.origin, aud: 'https://other.test/api/mcp', sub: 'p', sid: 's' }, NOW, 60);
    expect(readAccessToken(ring, config, t, NOW)).toBeNull();
    const good = signToken(ring, 'at', { iss: config.origin, aud: config.resource, sub: 'p', sid: 's', cid: 'X' }, NOW, 60);
    expect(readAccessToken(ring, config, good, NOW)).toEqual({ userId: 'p', sid: 's', clientName: 'X' });
    expect(readAccessToken(ring, config, good, NOW + 60)).toBeNull();
    expect(revocableOf(ring, good)).toEqual({ userId: 'p', sid: 's' });
    expect(revocableOf(ring, 'junk')).toBeNull();
  });
});
