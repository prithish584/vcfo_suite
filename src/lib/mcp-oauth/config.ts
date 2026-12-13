/**
 * MCP SIGN-IN (Dec 2026). VCFO Suite's MCP link (`/api/mcp`) takes a standard OAuth 2.1 sign-in, so a
 * person pastes `https://vcfosuite.com/api/mcp` into Claude (custom connector) or presses Connect in
 * SBC Firm OS, signs in with their own VCFO Suite login, and the link acts as that person. Notes:
 * `docs/context/notes/firm-os-link.md`, "Sign-in".
 *
 * This file reads the settings. Pure: env only.
 *
 *   MCP_OAUTH_ISSUER   optional: the public origin (https, no path), e.g. https://vcfosuite.com.
 *                      Without it, SITE_URL / NEXT_PUBLIC_SITE_URL (siteUrl()) is used.
 *   MCP_OAUTH_OFF=1    switches the sign-in off; the shared key (FIRM_OS_MCP_TOKEN) still works.
 *   FIRM_OS_MCP_OFF=1  switches the whole link off, sign-in included.
 */

type Env = Record<string, string | undefined>;

export const SCOPE = 'mcp';
export const RESOURCE_PATH = '/api/mcp';
export const PROTECTED_RESOURCE_PATH = '/.well-known/oauth-protected-resource';
export const AUTHORIZATION_SERVER_PATH = '/.well-known/oauth-authorization-server';
export const AUTHORIZE_PATH = '/oauth/authorize';
export const TOKEN_PATH = '/api/oauth/token';
export const REGISTER_PATH = '/api/oauth/register';
export const REVOKE_PATH = '/api/oauth/revoke';

export interface McpOAuthConfig {
  /** True when the sign-in is switched off (MCP_OAUTH_OFF or FIRM_OS_MCP_OFF). */
  off: boolean;
  /** The issuer: the public origin, no trailing slash. */
  origin: string;
  /** The MCP endpoint tokens are for (`aud`). */
  resource: string;
}

const truthy = (v: string | undefined) => ['1', 'true', 'yes', 'on'].includes((v ?? '').trim().toLowerCase());

/** An https origin with no path, query or fragment, or null. `http://localhost` is allowed for local dev. */
export function cleanOrigin(raw: string | null | undefined): string | null {
  const v = raw?.trim().replace(/\/+$/, '');
  if (!v) return null;
  let url: URL;
  try {
    url = new URL(v);
  } catch {
    return null;
  }
  const local = url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1');
  if (url.protocol !== 'https:' && !local) return null;
  if (url.username || url.password || url.search || url.hash || (url.pathname && url.pathname !== '/')) return null;
  return url.origin;
}

export function readMcpOAuthConfig(env: Env, siteOrigin: string): McpOAuthConfig {
  const off = truthy(env.MCP_OAUTH_OFF) || truthy(env.FIRM_OS_MCP_OFF);
  const origin = cleanOrigin(env.MCP_OAUTH_ISSUER) ?? siteOrigin.trim().replace(/\/+$/, '');
  return { off, origin, resource: `${origin}${RESOURCE_PATH}` };
}

/** The `WWW-Authenticate` value of a 401 from the MCP endpoint (RFC 9728 §5.1). */
export function challengeHeader(config: McpOAuthConfig): string {
  return `Bearer resource_metadata="${config.origin}${PROTECTED_RESOURCE_PATH}", scope="${SCOPE}"`;
}

/** RFC 9728: the protected resource metadata. */
export function protectedResourceMetadata(config: McpOAuthConfig) {
  return {
    resource: config.resource,
    authorization_servers: [config.origin],
    scopes_supported: [SCOPE],
    bearer_methods_supported: ['header'],
    resource_name: 'VCFO Suite',
  };
}

/** RFC 8414: the authorization server metadata. */
export function authorizationServerMetadata(config: McpOAuthConfig) {
  const o = config.origin;
  return {
    issuer: o,
    authorization_endpoint: `${o}${AUTHORIZE_PATH}`,
    token_endpoint: `${o}${TOKEN_PATH}`,
    registration_endpoint: `${o}${REGISTER_PATH}`,
    revocation_endpoint: `${o}${REVOKE_PATH}`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    revocation_endpoint_auth_methods_supported: ['none'],
    scopes_supported: [SCOPE],
    authorization_response_iss_parameter_supported: true,
    service_documentation: `${o}/`,
  };
}
