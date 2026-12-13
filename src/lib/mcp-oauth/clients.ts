import { createHash, timingSafeEqual } from 'node:crypto';
import { signToken, verifyToken, type Keyring } from './jwt';

/**
 * Dynamic client registration (RFC 7591), stateless: the client id is a signed token that holds the
 * client's name and its callback addresses, so no table is needed. Public clients only (no secret):
 * every sign-in must use PKCE S256.
 */

export const MAX_REDIRECTS = 10;
export const MAX_REDIRECT_LENGTH = 2000;
export const MAX_NAME = 80;
export const DEFAULT_NAME = 'MCP client';

export interface RegisteredClient {
  clientId: string;
  name: string;
  redirectUris: string[];
}

export type RegistrationResult =
  | { ok: true; client: RegisteredClient; issuedAt: number }
  | { ok: false; error: 'invalid_redirect_uri' | 'invalid_client_metadata'; description: string };

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

/** True for an http address on this machine (RFC 8252 §7.3): any port is allowed there. */
export function isLoopback(url: URL): boolean {
  return url.protocol === 'http:' && LOOPBACK.has(url.hostname);
}

/** A callback address a client may register: https anywhere, or http on loopback; no fragment, no user info. */
export function redirectProblem(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw) return 'Each redirect URI must be a string.';
  if (raw.length > MAX_REDIRECT_LENGTH) return 'A redirect URI is too long.';
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return 'A redirect URI is not a valid address.';
  }
  if (url.hash || raw.includes('#')) return 'A redirect URI must not have a fragment.';
  if (url.username || url.password) return 'A redirect URI must not carry a user name or password.';
  if (url.protocol === 'https:') return null;
  if (isLoopback(url)) return null;
  return 'A redirect URI must use https, or http on localhost.';
}

/** The client's name: trimmed, control characters removed, at most 80 characters. */
export function cleanClientName(raw: unknown): string {
  // eslint-disable-next-line no-control-regex -- removing control characters is the point.
  const v = typeof raw === 'string' ? raw.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' ').replace(/\s+/g, ' ').trim() : '';
  return (v || DEFAULT_NAME).slice(0, MAX_NAME).trim() || DEFAULT_NAME;
}

/** Reads a registration request (RFC 7591 §2) and issues the client id. */
export function registerClient(ring: Keyring, body: unknown, nowS: number): RegistrationResult {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, error: 'invalid_client_metadata', description: 'The body must be a JSON object.' };
  const b = body as Record<string, unknown>;
  const uris = b.redirect_uris;
  if (!Array.isArray(uris) || uris.length === 0) return { ok: false, error: 'invalid_redirect_uri', description: 'redirect_uris must list at least one address.' };
  if (uris.length > MAX_REDIRECTS) return { ok: false, error: 'invalid_redirect_uri', description: `At most ${MAX_REDIRECTS} redirect URIs.` };
  for (const u of uris) {
    const problem = redirectProblem(u);
    if (problem) return { ok: false, error: 'invalid_redirect_uri', description: problem };
  }
  const method = b.token_endpoint_auth_method;
  if (method !== undefined && method !== 'none') {
    return { ok: false, error: 'invalid_client_metadata', description: 'Only public clients (token_endpoint_auth_method "none") are supported.' };
  }
  const grants = b.grant_types;
  if (grants !== undefined && (!Array.isArray(grants) || grants.some((g) => g !== 'authorization_code' && g !== 'refresh_token'))) {
    return { ok: false, error: 'invalid_client_metadata', description: 'Only the authorization_code and refresh_token grants are supported.' };
  }
  const responses = b.response_types;
  if (responses !== undefined && (!Array.isArray(responses) || responses.some((r) => r !== 'code'))) {
    return { ok: false, error: 'invalid_client_metadata', description: 'Only the "code" response type is supported.' };
  }
  const name = cleanClientName(b.client_name);
  const redirectUris = [...new Set(uris as string[])];
  const clientId = signToken(ring, 'client', { n: name, r: redirectUris }, nowS);
  return { ok: true, client: { clientId, name, redirectUris }, issuedAt: nowS };
}

/** The client a client id names, or null when it was not issued here. */
export function readClient(ring: Keyring, clientId: unknown, nowS: number): RegisteredClient | null {
  const c = verifyToken(ring, 'client', clientId, nowS);
  if (!c || typeof c.n !== 'string' || !Array.isArray(c.r) || c.r.some((u) => typeof u !== 'string')) return null;
  return { clientId: clientId as string, name: cleanClientName(c.n), redirectUris: c.r as string[] };
}

/**
 * The registered address `given` matches: exactly, or for a loopback address the same address on
 * any port (RFC 8252 §7.3). Null when none matches.
 */
export function matchRedirect(client: RegisteredClient, given: unknown): string | null {
  if (typeof given !== 'string' || !given || given.length > MAX_REDIRECT_LENGTH || given.includes('#')) return null;
  if (client.redirectUris.includes(given)) return given;
  let g: URL;
  try {
    g = new URL(given);
  } catch {
    return null;
  }
  if (!isLoopback(g)) return null;
  for (const r of client.redirectUris) {
    let u: URL;
    try {
      u = new URL(r);
    } catch {
      continue;
    }
    if (isLoopback(u) && u.hostname === g.hostname && u.pathname === g.pathname && u.search === g.search) return given;
  }
  return null;
}

/** A short hash of a client id, so a refresh token is tied to the client without holding the whole id. */
export function clientHash(clientId: string): string {
  return createHash('sha256').update(clientId).digest('base64url').slice(0, 22);
}

export function sameText(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** PKCE S256 (RFC 7636 §4.6): the verifier's SHA-256 matches the challenge. Verifier 43–128 unreserved characters. */
export function pkceMatches(verifier: unknown, challenge: string): boolean {
  if (typeof verifier !== 'string' || !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) return false;
  return sameText(createHash('sha256').update(verifier).digest('base64url'), challenge);
}

/** A code challenge as S256 makes it: 43 base64url characters. */
export const CHALLENGE = /^[A-Za-z0-9_-]{43}$/;
