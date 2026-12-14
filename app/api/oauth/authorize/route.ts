import { requireAuth } from '@/auth/guards';
import { authSecrets } from '@/auth/secrets';
import { checkAuthorize, consentMatches, errorRedirect, issueCode } from '@/lib/mcp-oauth/grants';
import { readParams } from '@/lib/mcp-oauth/http';
import { mayUseLink, mcpKeyring, mcpOAuthConfig } from '@/lib/mcp-oauth/server';

export const dynamic = 'force-dynamic';

function page(status: number, message: string): Response {
  return new Response(message, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
}

function seeOther(location: string): Response {
  return new Response(null, { status: 303, headers: { Location: location, 'Cache-Control': 'no-store' } });
}

/**
 * POST /api/oauth/authorize — the consent screen's Allow and Cancel. Checks the signed-in person, the
 * request and the consent token again (bound to this person and this exact request), then sends the
 * browser back to the app with a code (Allow) or access_denied (Cancel). No CORS: same site only.
 */
export async function POST(request: Request) {
  const config = mcpOAuthConfig();
  if (config.off || authSecrets().length === 0) return page(404, 'Not found');
  const params = await readParams(request);
  if (params.ok === false) return page(params.status, params.description);
  const nowS = Math.floor(Date.now() / 1000);
  const ring = mcpKeyring();
  const check = checkAuthorize(ring, config, params.value, nowS);
  if (check.kind === 'fatal') return page(400, check.message);
  if (check.kind === 'redirect') return seeOther(check.location);
  const r = check.request;

  const viewer = await requireAuth();
  if (!viewer.ok || !mayUseLink(viewer.ctx, { clients: true })) return page(403, 'This login cannot connect apps to VCFO Suite.');
  if (!consentMatches(ring, params.value.consent, viewer.ctx.userId, r, nowS)) {
    return page(400, 'This page has expired. Go back to the app and connect again.');
  }
  if (params.value.action === 'allow') return seeOther(issueCode(ring, config, viewer.ctx.userId, r, nowS));
  return seeOther(errorRedirect(config, r.redirectUri, 'access_denied', 'The person said no.', r.state));
}
