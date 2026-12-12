import { NextResponse } from 'next/server';

import { actingEmailOf, bearerOf, tokenMatches } from '@/lib/firm-os-link/auth';
import { readFirmOsLinkConfig } from '@/lib/firm-os-link/config';
import { handleMessage, RPC } from '@/lib/firm-os-link/protocol';
import { linkServerFor, resolveActor, type LinkVia } from '@/lib/firm-os-link/server-tools';
import { challengeHeader } from '@/lib/mcp-oauth/config';
import { accessTokenContext, mcpOAuthConfig } from '@/lib/mcp-oauth/server';
import { firmOsMcpToken } from '@/lib/secrets/app-secrets';
import type { AuthContext } from '@/auth/guards';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'private, no-store, max-age=0, must-revalidate' };
const MAX_BODY = 256 * 1024;

const rpcError = (status: number, code: number, message: string) =>
  NextResponse.json({ jsonrpc: '2.0', id: null, error: { code, message } }, { status, headers: NO_STORE });

/**
 * POST /api/mcp — VCFO Suite as a Model Context Protocol server (Dec 2026), for Claude's custom
 * connectors and SBC Firm OS. Streamable HTTP, stateless: one JSON-RPC request in, one JSON reply out.
 * Notes: `docs/context/notes/firm-os-link.md`.
 *
 * Two ways in, both acting as one VCFO Suite person with that person's scope:
 *
 *   Authorization: Bearer <access token>        from the sign-in (`src/lib/mcp-oauth/`): the person
 *                                               who signed in; their device row must be live
 *   Authorization: Bearer <FIRM_OS_MCP_TOKEN>   the shared key (fallback, only when set), with
 *   X-VCFO-Acting-User: <email>                 the person asking in Firm OS
 *
 * Neither gives 401 with a `WWW-Authenticate` that points to the sign-in metadata, so a client can
 * start the sign-in. 404 while the link is off (FIRM_OS_MCP_OFF), or when the sign-in is off and no
 * key is set. Every tool call is audited by name; reads are masked.
 */
export async function POST(request: Request) {
  const config = readFirmOsLinkConfig();
  const oauth = mcpOAuthConfig();
  if (config.off || (oauth.off && !config.ready)) return NextResponse.json({ error: 'not_found' }, { status: 404, headers: NO_STORE });

  const bearer = bearerOf(request);
  let signedIn: AuthContext | null = null;
  let keyed = false;
  if (config.ready) {
    const secret = await firmOsMcpToken.get().catch(() => undefined);
    keyed = tokenMatches(bearer, secret);
  }
  if (!keyed && !oauth.off) signedIn = await accessTokenContext(bearer).catch(() => null);
  if (!keyed && !signedIn) {
    const challenge = oauth.off ? 'Bearer realm="vcfo-suite"' : challengeHeader(oauth);
    return NextResponse.json(
      { error: 'unauthorized', error_description: 'Sign in to VCFO Suite to use this link.' },
      { status: 401, headers: { ...NO_STORE, 'WWW-Authenticate': challenge } },
    );
  }

  const raw = await request.text();
  if (raw.length > MAX_BODY) return rpcError(413, RPC.invalidRequest, 'The request is too large.');
  let message: unknown;
  try {
    message = JSON.parse(raw);
  } catch {
    return rpcError(400, RPC.parse, 'The body is not JSON.');
  }
  if (Array.isArray(message)) return rpcError(400, RPC.invalidRequest, 'Batches are not supported.');

  try {
    // The actor is resolved only when a tool is listed or called, so initialize and ping stay cheap.
    const acting = actingEmailOf(request);
    const reply = await handleMessage(message, async () => {
      if (signedIn) return linkServerFor(signedIn, 'oauth' satisfies LinkVia, config);
      const actor = await resolveActor(acting, config);
      if (actor.ok === false) throw new ActorRefused(actor.reason);
      return linkServerFor(actor.ctx, actor.via, config);
    });
    if (reply === null) return new NextResponse(null, { status: 202, headers: NO_STORE });
    return NextResponse.json(reply, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof ActorRefused) {
      const text =
        error.reason === 'no_actor'
          ? 'Firm OS did not say who is asking, and no service login is set (FIRM_OS_MCP_SERVICE_EMAIL).'
          : 'The person asking has no active staff login with Ask VCFO in VCFO Suite.';
      const id = typeof (message as { id?: unknown })?.id === 'string' || typeof (message as { id?: unknown })?.id === 'number' ? (message as { id: string | number }).id : null;
      return NextResponse.json({ jsonrpc: '2.0', id, error: { code: -32001, message: text } }, { status: 403, headers: NO_STORE });
    }
    console.error('[firm-os-link] request failed', error instanceof Error ? error.message : error);
    return rpcError(500, RPC.internal, 'VCFO Suite could not answer just now.');
  }
}

class ActorRefused extends Error {
  constructor(readonly reason: 'no_actor' | 'not_staff') {
    super(reason);
  }
}

/** No server-sent event stream and no sessions: GET and DELETE are not offered (spec: 405). */
export function GET() {
  return new NextResponse(null, { status: 405, headers: { ...NO_STORE, Allow: 'POST' } });
}

export function DELETE() {
  return new NextResponse(null, { status: 405, headers: { ...NO_STORE, Allow: 'POST' } });
}
