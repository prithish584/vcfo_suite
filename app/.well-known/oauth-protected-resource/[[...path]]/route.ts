import { protectedResourceMetadata } from '@/lib/mcp-oauth/config';
import { CORS, preflight } from '@/lib/mcp-oauth/http';
import { mcpOAuthConfig } from '@/lib/mcp-oauth/server';

export const dynamic = 'force-dynamic';

/**
 * GET /.well-known/oauth-protected-resource (and `/api/mcp` after it, RFC 9728 §3.1): where an MCP
 * client learns that /api/mcp takes a VCFO Suite sign-in. Notes: docs/context/notes/firm-os-link.md.
 */
export function GET() {
  const config = mcpOAuthConfig();
  if (config.off) return Response.json({ error: 'not_found' }, { status: 404, headers: CORS });
  return Response.json(protectedResourceMetadata(config), { headers: { ...CORS, 'Cache-Control': 'public, max-age=300' } });
}

export const OPTIONS = preflight;
