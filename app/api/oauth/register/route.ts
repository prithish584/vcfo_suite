import { registerClient } from '@/lib/mcp-oauth/clients';
import { json, preflight, readJson } from '@/lib/mcp-oauth/http';
import { mcpKeyring, mcpOAuthConfig } from '@/lib/mcp-oauth/server';
import { authSecrets } from '@/auth/secrets';

export const dynamic = 'force-dynamic';

/**
 * POST /api/oauth/register — dynamic client registration (RFC 7591) for MCP clients such as Claude and
 * SBC Firm OS. Stateless: the client id is signed and holds the name and callback addresses.
 */
export async function POST(request: Request) {
  if (mcpOAuthConfig().off || authSecrets().length === 0) return json({ error: 'not_found' }, 404);
  const body = await readJson(request);
  if (body.ok === false) return json({ error: body.error, error_description: body.description }, body.status);
  const nowS = Math.floor(Date.now() / 1000);
  const result = registerClient(mcpKeyring(), body.value, nowS);
  if (result.ok === false) return json({ error: result.error, error_description: result.description }, 400);
  const { client } = result;
  return json(
    {
      client_id: client.clientId,
      client_name: client.name,
      redirect_uris: client.redirectUris,
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
      client_id_issued_at: result.issuedAt,
      scope: 'mcp',
    },
    201,
  );
}

export const OPTIONS = preflight;
