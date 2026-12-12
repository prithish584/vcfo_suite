import { createHmac, hkdfSync, timingSafeEqual } from 'node:crypto';

/**
 * Small HS256 JWTs for the MCP sign-in, with node:crypto only. Each kind of token (client, consent,
 * code, access, refresh) is signed with its own key, derived from AUTH_SECRET with HKDF, and carries
 * its kind in `typ`; so a token of one kind can never pass as another, even with the same claims.
 * Verification also tries the previous AUTH_SECRET, so a rotation does not break connections.
 */

export type TokenKind = 'client' | 'consent' | 'code' | 'at' | 'rt';

const INFO = 'vcfo-mcp-oauth-v1';
const HEADER = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
/** Longest token accepted, so a huge header cannot cost a hash. A client id holds up to 10 addresses. */
const MAX_TOKEN = 24_000;

export interface Keyring {
  /** Signs: the key from the current secret. */
  sign(kind: TokenKind): Buffer;
  /** Verifies: current first, then previous. */
  verify(kind: TokenKind): Buffer[];
}

/** The keys from the Auth.js secrets (newest first). Empty secrets give an empty ring, which signs nothing. */
export function keyringOf(secrets: readonly string[]): Keyring {
  const derive = (secret: string, kind: TokenKind) => Buffer.from(hkdfSync('sha256', secret, 'vcfo-mcp-oauth', `${INFO}:${kind}`, 32));
  return {
    sign(kind) {
      if (!secrets[0]) throw new Error('AUTH_SECRET is not set');
      return derive(secrets[0], kind);
    },
    verify: (kind) => secrets.filter(Boolean).map((s) => derive(s, kind)),
  };
}

export type Claims = Record<string, unknown> & { typ: TokenKind; iat: number; exp?: number };

const mac = (key: Buffer, data: string) => createHmac('sha256', key).update(data).digest();

/** Signs the claims as kind `kind`; `iat` is set from `nowS`, `exp` from `ttlS` when given. */
export function signToken(ring: Keyring, kind: TokenKind, claims: Record<string, unknown>, nowS: number, ttlS?: number): string {
  const body: Claims = { ...claims, typ: kind, iat: nowS, ...(ttlS ? { exp: nowS + ttlS } : {}) };
  const payload = Buffer.from(JSON.stringify(body)).toString('base64url');
  const data = `${HEADER}.${payload}`;
  return `${data}.${mac(ring.sign(kind), data).toString('base64url')}`;
}

/** The claims of a valid, unexpired token of kind `kind`, or null. */
export function verifyToken(ring: Keyring, kind: TokenKind, token: unknown, nowS: number): Claims | null {
  if (typeof token !== 'string' || token.length > MAX_TOKEN) return null;
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== HEADER || !parts[1] || !parts[2]) return null;
  const data = `${parts[0]}.${parts[1]}`;
  let given: Buffer;
  try {
    given = Buffer.from(parts[2], 'base64url');
  } catch {
    return null;
  }
  const ok = ring.verify(kind).some((key) => {
    const want = mac(key, data);
    return want.length === given.length && timingSafeEqual(want, given);
  });
  if (!ok) return null;
  let claims: unknown;
  try {
    claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (!claims || typeof claims !== 'object' || Array.isArray(claims)) return null;
  const c = claims as Claims;
  if (c.typ !== kind || typeof c.iat !== 'number') return null;
  if (c.exp !== undefined && (typeof c.exp !== 'number' || c.exp <= nowS)) return null;
  return c;
}
