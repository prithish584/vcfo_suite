import { NextResponse } from 'next/server';
import { requireAnyRole } from '@/auth/guards';
import { noDemo } from '@/lib/demo-logins';
import { publicErrorMessage } from '@/lib/api-error';
import { disconnectZohoMcp, getZohoMcpStatus, saveZohoMcpConnection, ZohoMcpInputError } from '@/db/repositories/integrations';

/**
 * The Zoho MCP hub connection (ask-general 4.6). Any staff role may read, connect or disconnect
 * it (DECISIONS #3); the repository audits who did it and keeps the URL and key encrypted. No
 * response carries the URL path or the key.
 *
 *   GET    → { connected, host, connectedAt, lastUsed, lastError }
 *   POST   { url, key? } → connect (replaces the previous connection)
 *   DELETE → disconnect
 */
const staff = () => requireAnyRole('super_admin', 'admin', 'manager', 'intern');

export async function GET() {
  const guard = await staff();
  if (guard.ok === false) return NextResponse.json({ error: guard.error }, { status: guard.status });
  return NextResponse.json(await getZohoMcpStatus(guard.ctx));
}

export async function POST(request: Request) {
  const guard = noDemo(await staff());
  if (guard.ok === false) return NextResponse.json({ error: guard.error }, { status: guard.status });
  const body = (await request.json().catch(() => null)) as { url?: unknown; key?: unknown } | null;
  if (!body || typeof body.url !== 'string' || !body.url.trim()) return NextResponse.json({ error: 'Paste the Zoho MCP server URL.' }, { status: 400 });
  try {
    const saved = await saveZohoMcpConnection(guard.ctx, { url: body.url, key: typeof body.key === 'string' ? body.key : null });
    return NextResponse.json({ ok: true, host: saved.host });
  } catch (err) {
    if (err instanceof ZohoMcpInputError) return NextResponse.json({ error: err.message }, { status: 400 });
    return NextResponse.json({ error: publicErrorMessage(err, 'connect_failed') }, { status: 500 });
  }
}

export async function DELETE() {
  const guard = noDemo(await staff());
  if (guard.ok === false) return NextResponse.json({ error: guard.error }, { status: guard.status });
  try {
    return NextResponse.json({ ok: true, ...(await disconnectZohoMcp(guard.ctx)) });
  } catch (err) {
    return NextResponse.json({ error: publicErrorMessage(err, 'disconnect_failed') }, { status: 500 });
  }
}
