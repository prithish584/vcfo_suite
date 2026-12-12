import { authorizationServerMetadata } from '@/lib/mcp-oauth/config';
import { CORS, preflight } from '@/lib/mcp-oauth/http';
import { mcpOAuthConfig } from '@/lib/mcp-oauth/server';

export const dynamic = 'force-dynamic';

/** GET /.well-known/oauth-authorization-server (any path after it, RFC 8414 §3): the sign-in endpoints. */
export function GET() {
  const config = mcpOAuthConfig();
  if (config.off) return Response.json({ error: 'not_found' }, { status: 404, headers: CORS });
  return Response.json(authorizationServerMetadata(config), { headers: { ...CORS, 'Cache-Control': 'public, max-age=300' } });
}

export const OPTIONS = preflight;
