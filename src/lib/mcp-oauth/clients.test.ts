import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { cleanClientName, matchRedirect, pkceMatches, readClient, registerClient } from './clients';
import { keyringOf, signToken } from './jwt';

const ring = keyringOf(['secret-one-secret-one-secret-one-1']);
const NOW = 1_800_000_000;

const ok = (body: unknown) => {
  const r = registerClient(ring, body, NOW);
  if (r.ok === false) throw new Error(r.description);
  return r.client;
};

describe('client registration (RFC 7591)', () => {
  it('issues a signed client id that reads back to the same name and addresses', () => {
    const c = ok({ client_name: '  Claude\u0007 ', redirect_uris: ['https://claude.ai/api/mcp/auth_callback', 'https://claude.ai/api/mcp/auth_callback'] });
    expect(c.name).toBe('Claude');
    expect(c.redirectUris).toEqual(['https://claude.ai/api/mcp/auth_callback']);
    expect(readClient(ring, c.clientId, NOW)).toEqual(c);
  });

  it('names a client "MCP client" by default and cuts a long name to 80 characters', () => {
    expect(ok({ redirect_uris: ['https://a.test/cb'] }).name).toBe('MCP client');
    expect(cleanClientName('x'.repeat(200))).toHaveLength(80);
    expect(cleanClientName('a b\nc')).toBe('a b c');
  });

  it('refuses bad callback addresses', () => {
    const bad = (redirect_uris: unknown) => registerClient(ring, { redirect_uris }, NOW);
    expect(bad([])).toMatchObject({ ok: false, error: 'invalid_redirect_uri' });
    expect(bad('https://a.test')).toMatchObject({ ok: false, error: 'invalid_redirect_uri' });
    expect(bad(Array.from({ length: 11 }, (_, i) => `https://a.test/${i}`))).toMatchObject({ ok: false, error: 'invalid_redirect_uri' });
    expect(bad(['http://a.test/cb'])).toMatchObject({ ok: false, error: 'invalid_redirect_uri' });
    expect(bad(['https://a.test/cb#x'])).toMatchObject({ ok: false, error: 'invalid_redirect_uri' });
    expect(bad(['https://u:p@a.test/cb'])).toMatchObject({ ok: false, error: 'invalid_redirect_uri' });
    expect(bad([`https://a.test/${'x'.repeat(2000)}`])).toMatchObject({ ok: false, error: 'invalid_redirect_uri' });
    expect(bad(['javascript:alert(1)'])).toMatchObject({ ok: false, error: 'invalid_redirect_uri' });
    expect(bad(['http://localhost:7777/cb'])).toMatchObject({ ok: true });
    expect(bad(['http://127.0.0.1/cb'])).toMatchObject({ ok: true });
  });

  it('takes public clients only', () => {
    expect(registerClient(ring, { redirect_uris: ['https://a.test/cb'], token_endpoint_auth_method: 'client_secret_basic' }, NOW)).toMatchObject({ ok: false, error: 'invalid_client_metadata' });
    expect(registerClient(ring, { redirect_uris: ['https://a.test/cb'], grant_types: ['client_credentials'] }, NOW)).toMatchObject({ ok: false, error: 'invalid_client_metadata' });
    expect(registerClient(ring, { redirect_uris: ['https://a.test/cb'], response_types: ['token'] }, NOW)).toMatchObject({ ok: false, error: 'invalid_client_metadata' });
    expect(registerClient(ring, null, NOW)).toMatchObject({ ok: false, error: 'invalid_client_metadata' });
  });

  it('cannot be forged: a client id signed elsewhere, or of another kind, is not a client', () => {
    const elsewhere = signToken(keyringOf(['attacker-secret-attacker-secret-1']), 'client', { n: 'Evil', r: ['https://evil.test/cb'] }, NOW);
    expect(readClient(ring, elsewhere, NOW)).toBeNull();
    const otherKind = signToken(ring, 'consent', { n: 'Evil', r: ['https://evil.test/cb'] }, NOW);
    expect(readClient(ring, otherKind, NOW)).toBeNull();
    expect(readClient(ring, 'not-a-token', NOW)).toBeNull();
  });

  it('matches a callback exactly, or a loopback one on another port only', () => {
    const c = ok({ redirect_uris: ['https://a.test/cb', 'http://127.0.0.1:3000/callback?x=1'] });
    expect(matchRedirect(c, 'https://a.test/cb')).toBe('https://a.test/cb');
    expect(matchRedirect(c, 'https://a.test/cb2')).toBeNull();
    expect(matchRedirect(c, 'https://a.test:444/cb')).toBeNull();
    expect(matchRedirect(c, 'http://127.0.0.1:55321/callback?x=1')).toBe('http://127.0.0.1:55321/callback?x=1');
    expect(matchRedirect(c, 'http://127.0.0.1:55321/other?x=1')).toBeNull();
    expect(matchRedirect(c, 'http://localhost:3000/callback?x=1')).toBeNull();
    expect(matchRedirect(c, 'https://a.test/cb#frag')).toBeNull();
  });

  it('checks PKCE S256', () => {
    const verifier = 'v'.repeat(43) + '-._~';
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    expect(pkceMatches(verifier, challenge)).toBe(true);
    expect(pkceMatches('w'.repeat(47), challenge)).toBe(false);
    expect(pkceMatches('short', challenge)).toBe(false);
    expect(pkceMatches(undefined, challenge)).toBe(false);
  });
});
