import { NextResponse } from 'next/server';
import { requireStaff } from '@/auth/guards';
import { publicErrorMessage } from '@/lib/api-error';
import { listConnections } from '@/lib/connections/status';

/**
 * GET /api/connections — every connector's state, last use and last error for Settings >
 * Connections and the chat's Connect button (docs/specs/ask-general/SPEC.md, Changes 7). Any staff
 * role; clients, developers and partners get 403. No token or key is part of the answer.
 */
export async function GET() {
  const guard = await requireStaff();
  if (guard.ok === false) return NextResponse.json({ error: guard.error }, { status: guard.status });
  try {
    return NextResponse.json({ connections: await listConnections(guard.ctx) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return NextResponse.json({ error: publicErrorMessage(err, 'status_failed') }, { status: 500 });
  }
}
