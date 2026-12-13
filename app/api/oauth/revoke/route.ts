import { revocableOf } from '@/lib/mcp-oauth/grants';
import { json, preflight, readParams } from '@/lib/mcp-oauth/http';
import { mcpKeyring, mcpOAuthConfig } from '@/lib/mcp-oauth/server';
import { authSecrets } from '@/auth/secrets';
import { systemRevokeSession } from '@/db/repositories/user-sessions';

export const dynamic = 'force-dynamic';

/**
 * POST /api/oauth/revoke — token revocation (RFC 7009). An access or refresh token ends its device row,
 * so the connection stops at once. Answers 200 for any token, valid or not (RFC 7009 §2.2).
 */
export async function POST(request: Request) {
  if (mcpOAuthConfig().off || authSecrets().length === 0) return json({ error: 'not_found' }, 404);
  const params = await readParams(request);
  if (params.ok === false) return json({ error: params.error, error_description: params.description }, params.status);
  if (!params.value.token) return json({ error: 'invalid_request', error_description: 'token is required.' }, 400);
  const found = revocableOf(mcpKeyring(), params.value.token);
  if (found) await systemRevokeSession(found.sid, found.userId);
  return json({}, 200);
}

export const OPTIONS = preflight;
