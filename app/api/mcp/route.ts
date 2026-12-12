import { NextResponse } from 'next/server';

import { actingEmailOf, bearerOf, tokenMatches } from '@/lib/firm-os-link/auth';
import { readFirmOsLinkConfig } from '@/lib/firm-os-link/config';
import { handleMessage, RPC } from '@/lib/firm-os-link/protocol';
import { linkServerFor, resolveActor } from '@/lib/firm-os-link/server-tools';
import { firmOsMcpToken } from '@/lib/secrets/app-secrets';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'private, no-store, max-age=0, must-revalidate' };
const MAX_BODY = 256 * 1024;

const rpcError = (status: number, code: number, message: string) =>
  NextResponse.json({ jsonrpc: '2.0', id: null, error: { code, message } }, { status, headers: NO_STORE });

/**
 * POST /api/mcp — VCFO Suite as a Model Context Protocol server for SBC Firm OS (Dec 2026).
 * Streamable HTTP, stateless: one JSON-RPC request in, one JSON reply out. Notes:
 * `docs/context/notes/firm-os-link.md`.
 *
 *   Authorization: Bearer <FIRM_OS_MCP_TOKEN>   the shared key; a wrong or missing key gets 401
 *   X-VCFO-Acting-User: <email>                 the person asking in Firm OS; their scope applies
 *
 * Answers 404 while the link is off or no key is set, so the endpoint is not visible until
 * Farhath adds the key. Every tool call is audited by name; reads are masked.
 */
export async function POST(request: Request) {
  const config = readFirmOsLinkConfig();
  if (!config.ready) return NextResponse.json({ error: 'not_found' }, { status: 404, headers: NO_STORE });

  const secret = await firmOsMcpToken.get().catch(() => undefined);
  if (!tokenMatches(bearerOf(request), secret)) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401, headers: { ...NO_STORE, 'WWW-Authenticate': 'Bearer realm="vcfo-suite"' } });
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
          : 'The person asking has no active staff login in VCFO Suite.';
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
