import { tokenRequest } from '@/lib/mcp-oauth/grants';
import { json, preflight, readParams } from '@/lib/mcp-oauth/http';
import { mcpOAuthConfig, tokenPorts } from '@/lib/mcp-oauth/server';
import { authSecrets } from '@/auth/secrets';

export const dynamic = 'force-dynamic';

/**
 * POST /api/oauth/token — the sign-in's token endpoint (RFC 6749 §4.1.3, §6) for public clients with
 * PKCE. A code makes a device row (`MCP connector: <app>` in the person's Devices list); a refresh
 * keeps the same row. Revoking the row ends the connection.
 */
export async function POST(request: Request) {
  if (mcpOAuthConfig().off || authSecrets().length === 0) return json({ error: 'not_found' }, 404);
  const params = await readParams(request);
  if (params.ok === false) return json({ error: params.error, error_description: params.description }, params.status);
  try {
    const reply = await tokenRequest(tokenPorts(), params.value);
    const extra: Record<string, string> = reply.status === 401 ? { 'WWW-Authenticate': 'Bearer realm="vcfo-suite"' } : {};
    return json(reply.body, reply.status, extra);
  } catch (error) {
    console.error('[mcp-oauth] token failed', error instanceof Error ? error.message : error);
    return json({ error: 'server_error', error_description: 'VCFO Suite could not answer just now.' }, 500);
  }
}

export const OPTIONS = preflight;
