import { createHash } from 'node:crypto';
import { CHALLENGE, clientHash, matchRedirect, pkceMatches, readClient, sameText, type RegisteredClient } from './clients';
import { SCOPE, type McpOAuthConfig } from './config';
import { signToken, verifyToken, type Keyring } from './jwt';

/**
 * The sign-in grants: the authorize request, the consent token that guards the Allow form, the
 * authorization code, and the access and refresh tokens. Pure: the ports give the person and the
 * device row, so tests run with fakes.
 *
 *   code     120 s   client hash, redirect, challenge, person
 *   access   1 h     aud = the MCP endpoint, person, device row (`sid`), client name
 *   refresh  30 days aud, person, device row, client hash; a new one with each refresh
 *
 * Revoking the device row (Devices list, or the revocation endpoint) ends both tokens: every use
 * checks the row. Codes have no table, so a code can be replayed within its 120 s; PKCE means only
 * the client that started the sign-in holds the verifier.
 */

export const CODE_TTL_S = 120;
export const ACCESS_TTL_S = 3600;
export const REFRESH_TTL_S = 30 * 24 * 3600;
export const CONSENT_TTL_S = 600;
const MAX_STATE = 1000;

export type Params = Record<string, string | undefined>;

export interface AuthorizeRequest {
  client: RegisteredClient;
  redirectUri: string;
  challenge: string;
  state: string | null;
  scope: string;
}

export type AuthorizeCheck =
  | { kind: 'ok'; request: AuthorizeRequest }
  /** The client or its address cannot be trusted: show an error page and never redirect. */
  | { kind: 'fatal'; message: string }
  /** The client is known: send the error back to it. */
  | { kind: 'redirect'; location: string };

/** Adds `params` to a callback address that may already carry a query. */
export function withQuery(base: string, params: Record<string, string | null | undefined>): string {
  const url = new URL(base);
  for (const [k, v] of Object.entries(params)) if (v !== null && v !== undefined) url.searchParams.set(k, v);
  return url.toString();
}

export function errorRedirect(config: McpOAuthConfig, redirectUri: string, error: string, description: string, state: string | null): string {
  return withQuery(redirectUri, { error, error_description: description, state, iss: config.origin });
}

/** Checks an authorize request (RFC 6749 §4.1.1 with PKCE and RFC 8707 `resource`). */
export function checkAuthorize(ring: Keyring, config: McpOAuthConfig, q: Params, nowS: number): AuthorizeCheck {
  const client = readClient(ring, q.client_id, nowS);
  if (!client) return { kind: 'fatal', message: 'This app is not registered with VCFO Suite. Connect again from the app.' };
  const redirectUri = matchRedirect(client, q.redirect_uri);
  if (!redirectUri) return { kind: 'fatal', message: 'The return address does not match what the app registered.' };
  const state = q.state && q.state.length <= MAX_STATE ? q.state : null;
  const bad = (description: string) => ({ kind: 'redirect' as const, location: errorRedirect(config, redirectUri, 'invalid_request', description, state) });
  if (q.state && q.state.length > MAX_STATE) return bad('state is too long.');
  if (q.response_type !== 'code') return { kind: 'redirect', location: errorRedirect(config, redirectUri, 'unsupported_response_type', 'Only response_type=code is supported.', state) };
  if (!q.code_challenge || !CHALLENGE.test(q.code_challenge)) return bad('A PKCE code_challenge is required.');
  if (q.code_challenge_method !== 'S256') return bad('code_challenge_method must be S256.');
  if (q.resource !== undefined && q.resource !== config.resource) {
    return { kind: 'redirect', location: errorRedirect(config, redirectUri, 'invalid_target', 'resource must be this MCP endpoint.', state) };
  }
  const scopes = (q.scope ?? '').split(' ').filter(Boolean);
  if (scopes.some((s) => s !== SCOPE)) return { kind: 'redirect', location: errorRedirect(config, redirectUri, 'invalid_scope', `The only scope is "${SCOPE}".`, state) };
  return { kind: 'ok', request: { client, redirectUri, challenge: q.code_challenge, state, scope: SCOPE } };
}

function requestHash(r: AuthorizeRequest): string {
  return createHash('sha256').update(JSON.stringify([r.client.clientId, r.redirectUri, r.challenge, r.state ?? '', r.scope])).digest('base64url');
}

/** The Allow form's token: this person, this exact request, ten minutes. */
export function issueConsent(ring: Keyring, userId: string, r: AuthorizeRequest, nowS: number): string {
  return signToken(ring, 'consent', { sub: userId, h: requestHash(r) }, nowS, CONSENT_TTL_S);
}

export function consentMatches(ring: Keyring, token: unknown, userId: string, r: AuthorizeRequest, nowS: number): boolean {
  const c = verifyToken(ring, 'consent', token, nowS);
  return !!c && c.sub === userId && typeof c.h === 'string' && sameText(c.h, requestHash(r));
}

/** The callback address with a new code for this person. */
export function issueCode(ring: Keyring, config: McpOAuthConfig, userId: string, r: AuthorizeRequest, nowS: number): string {
  const code = signToken(ring, 'code', { sub: userId, ch: clientHash(r.client.clientId), ru: r.redirectUri, cc: r.challenge, sc: r.scope }, nowS, CODE_TTL_S);
  return withQuery(r.redirectUri, { code, state: r.state, iss: config.origin });
}

/** The person a token stands for, as the ports check them now. */
export interface TokenPerson {
  userId: string;
  email: string;
  name: string;
}

export interface TokenPorts {
  ring: Keyring;
  config: McpOAuthConfig;
  nowS: number;
  /** The person, if they still may use the link (active staff with Ask VCFO); with `sid`, the device row must be live. */
  person(userId: string, sid?: string): Promise<TokenPerson | null>;
  /** A new device row for this sign-in; its id, or null when it could not be made. */
  createSession(userId: string, clientName: string): Promise<string | null>;
  /** Called once a sign-in becomes a connection (for the audit log). Must not throw. */
  connected?(person: TokenPerson, clientName: string): Promise<void>;
}

export type TokenReply = { status: number; body: Record<string, unknown> };

const fail = (error: string, description: string, status = 400): TokenReply => ({ status, body: { error, error_description: description } });

function tokensFor(ports: TokenPorts, person: TokenPerson, sid: string, client: RegisteredClient): TokenReply {
  const { ring, config, nowS } = ports;
  const access = signToken(
    ring,
    'at',
    { iss: config.origin, aud: config.resource, sub: person.userId, sid, cid: client.name, email: person.email, name: person.name, scope: SCOPE },
    nowS,
    ACCESS_TTL_S,
  );
  const refresh = signToken(ring, 'rt', { iss: config.origin, aud: config.resource, sub: person.userId, sid, ch: clientHash(client.clientId) }, nowS, REFRESH_TTL_S);
  return { status: 200, body: { access_token: access, token_type: 'Bearer', expires_in: ACCESS_TTL_S, refresh_token: refresh, scope: SCOPE } };
}

/** The token endpoint (RFC 6749 §4.1.3 and §6) for public clients with PKCE. */
export async function tokenRequest(ports: TokenPorts, p: Params): Promise<TokenReply> {
  const { ring, config, nowS } = ports;
  if (p.resource !== undefined && p.resource !== config.resource) return fail('invalid_target', 'resource must be this MCP endpoint.');
  if (p.grant_type !== 'authorization_code' && p.grant_type !== 'refresh_token') {
    return fail('unsupported_grant_type', 'Use authorization_code or refresh_token.');
  }
  if (!p.client_id) return fail('invalid_request', 'client_id is required.');
  const client = readClient(ring, p.client_id, nowS);
  if (!client) return fail('invalid_client', 'This client is not registered here.', 401);

  if (p.grant_type === 'authorization_code') {
    if (!p.code || !p.redirect_uri || !p.code_verifier) return fail('invalid_request', 'code, redirect_uri and code_verifier are required.');
    const c = verifyToken(ring, 'code', p.code, nowS);
    if (!c || typeof c.sub !== 'string' || typeof c.cc !== 'string') return fail('invalid_grant', 'The code is not valid or has expired.');
    if (c.ch !== clientHash(client.clientId)) return fail('invalid_grant', 'The code was issued to another client.');
    if (c.ru !== p.redirect_uri) return fail('invalid_grant', 'redirect_uri does not match the sign-in.');
    if (!pkceMatches(p.code_verifier, c.cc)) return fail('invalid_grant', 'The code verifier does not match.');
    const person = await ports.person(c.sub);
    if (!person) return fail('invalid_grant', 'This login cannot use the VCFO Suite link.');
    const sid = await ports.createSession(person.userId, client.name);
    if (!sid) return { status: 500, body: { error: 'server_error', error_description: 'VCFO Suite could not finish the sign-in. Try again.' } };
    await ports.connected?.(person, client.name).catch(() => undefined);
    return tokensFor(ports, person, sid, client);
  }

  if (!p.refresh_token) return fail('invalid_request', 'refresh_token is required.');
  const r = verifyToken(ring, 'rt', p.refresh_token, nowS);
  if (!r || r.aud !== config.resource || r.iss !== config.origin || typeof r.sub !== 'string' || typeof r.sid !== 'string') return fail('invalid_grant', 'The sign-in has ended. Connect again.');
  if (r.ch !== clientHash(client.clientId)) return fail('invalid_grant', 'The refresh token was issued to another client.');
  const person = await ports.person(r.sub, r.sid);
  if (!person) return fail('invalid_grant', 'The sign-in has ended. Connect again.');
  return tokensFor(ports, person, r.sid, client);
}

export interface AccessGrant {
  userId: string;
  sid: string;
  clientName: string;
}

/** A valid access token for this MCP endpoint, or null. The device row is checked by the caller. */
export function readAccessToken(ring: Keyring, config: McpOAuthConfig, token: string | null, nowS: number): AccessGrant | null {
  if (!token) return null;
  const c = verifyToken(ring, 'at', token, nowS);
  if (!c || c.aud !== config.resource || c.iss !== config.origin) return null;
  if (typeof c.sub !== 'string' || typeof c.sid !== 'string') return null;
  return { userId: c.sub, sid: c.sid, clientName: typeof c.cid === 'string' ? c.cid : 'MCP client' };
}

/** The device row an access or refresh token belongs to, expired or not (RFC 7009), or null. */
export function revocableOf(ring: Keyring, token: unknown): { userId: string; sid: string } | null {
  for (const kind of ['rt', 'at'] as const) {
    // nowS 0: an expired token may still be revoked; its signature and kind still count.
    const c = verifyToken(ring, kind, token, 0);
    if (c && typeof c.sub === 'string' && typeof c.sid === 'string') return { userId: c.sub, sid: c.sid };
  }
  return null;
}
