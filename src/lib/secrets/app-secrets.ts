import 'server-only';
import { runtimeSecret } from './runtime-secret';

/**
 * The app's runtime secrets (M7). Each reads Secrets Manager when its `*_SECRET_ID` env var
 * is set (AWS) and the plain env var otherwise (local dev). See runtime-secret.ts.
 */

/** Ask VCFO: the Anthropic API key (SOC 2 exception 376, rotated by hand every 90 days). */
export const anthropicApiKey = runtimeSecret({
  envVar: 'ANTHROPIC_API_KEY',
  secretIdVar: 'ANTHROPIC_API_KEY_SECRET_ID',
  jsonKeys: ['ANTHROPIC_API_KEY', 'apiKey', 'api_key', 'key', 'value'],
});

/**
 * Firm OS agents (Plan A, Dec 2026): the API key of the firm's enterprise Claude console, where the
 * GST lane agents of SBC Firm OS run. Kept apart from ANTHROPIC_API_KEY (Ask VCFO), because it acts
 * on another account. See src/lib/firm-agents/config.ts.
 */
export const claudeAgentsApiKey = runtimeSecret({
  envVar: 'CLAUDE_AGENTS_API_KEY',
  secretIdVar: 'CLAUDE_AGENTS_API_KEY_SECRET_ID',
  jsonKeys: ['CLAUDE_AGENTS_API_KEY', 'ANTHROPIC_API_KEY', 'apiKey', 'api_key', 'key', 'value'],
});

/** Outlook mail: the Azure app client secret (SOC 2 exception 372, rotated by hand every 6 months). */
export const azureClientSecret = runtimeSecret({
  envVar: 'AZURE_AD_CLIENT_SECRET',
  secretIdVar: 'AZURE_AD_CLIENT_SECRET_SECRET_ID',
  jsonKeys: ['AZURE_AD_CLIENT_SECRET', 'clientSecret', 'client_secret', 'value'],
});

/**
 * Microsoft sign-in (S-650): the Entra app client secret. It can name the same secret as
 * AZURE_AD_CLIENT_SECRET_SECRET_ID when one Entra app serves both.
 */
export const entraSignInSecret = runtimeSecret({
  envVar: 'AUTH_MICROSOFT_ENTRA_ID_SECRET',
  secretIdVar: 'AUTH_MICROSOFT_ENTRA_ID_SECRET_ID',
  jsonKeys: ['AUTH_MICROSOFT_ENTRA_ID_SECRET', 'AZURE_AD_CLIENT_SECRET', 'clientSecret', 'client_secret', 'value'],
});

/**
 * Client logins (Dec 2026): the one shared temporary password every new client gets, and every
 * client who never signed in (scripts/reset-unused-client-passwords.ts). Farhath sets the value in
 * Secrets Manager himself; it never goes in code, logs or chat. See src/lib/password/client-temp-password.ts.
 */
export const clientTempPasswordSecret = runtimeSecret({
  envVar: 'CLIENT_TEMP_PASSWORD',
  secretIdVar: 'CLIENT_TEMP_PASSWORD_SECRET_ID',
  jsonKeys: ['CLIENT_TEMP_PASSWORD', 'password', 'value'],
});

/** True for an OAuth token error that means the client secret was refused. */
export function isInvalidClient(err: unknown): boolean {
  const e = err as { code?: unknown; status?: unknown; message?: unknown } | null;
  if (!e) return false;
  if (e.code === 'invalid_client' || e.status === 401) return true;
  return typeof e.message === 'string' && /invalid_client|AADSTS7000215|AADSTS7000222/i.test(e.message);
}

/**
 * Zoho (Integrations hub, docs/specs/integrations/ZOHO.md): the client secret of the server-based
 * app in the Zoho API console. ZOHO_CLIENT_SECRET locally; on AWS set ZOHO_CLIENT_SECRET_SECRET_ID
 * to the Secrets Manager secret `vcfo/zoho-client-secret` (plain string, or JSON with one of the keys).
 */
export const zohoClientSecret = runtimeSecret({
  envVar: 'ZOHO_CLIENT_SECRET',
  secretIdVar: 'ZOHO_CLIENT_SECRET_SECRET_ID',
  jsonKeys: ['ZOHO_CLIENT_SECRET', 'clientSecret', 'client_secret', 'value'],
});

/**
 * Firm OS link (Dec 2026): the key SBC Firm OS sends to `/api/mcp` to read VCFO Suite as a person
 * (src/lib/firm-os-link/). FIRM_OS_MCP_TOKEN locally; on AWS set FIRM_OS_MCP_TOKEN_SECRET_ID to the
 * Secrets Manager secret that holds it. The same value is VCFO_MCP_TOKEN on the Firm OS side.
 */
export const firmOsMcpToken = runtimeSecret({
  envVar: 'FIRM_OS_MCP_TOKEN',
  secretIdVar: 'FIRM_OS_MCP_TOKEN_SECRET_ID',
  jsonKeys: ['FIRM_OS_MCP_TOKEN', 'VCFO_MCP_TOKEN', 'token', 'key', 'value'],
});
