import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAdmin, requireAuth } from '@/auth/guards';
import { noDemo } from '@/lib/demo-logins';
import { parseJsonBody } from '@/lib/api/parse-body';
import { clientRoleKeys, setClientRoleKeys } from '@/db/repositories/access';
import { ALL_PORTAL_KEYS, PORTAL_CARDS } from '@/lib/access/client-portal';
import { accessErrorResponse, guardResponse } from '../_respond';

/**
 * The Client role (docs/specs/access-control/ONE-APP.md, P6): which client Home cards are on.
 * GET answers any signed-in person (the client portal reads it to hide cards; `keys` null means
 * every card is on). PUT saves the ticked cards; firm admins and the super admin only.
 */

const putSchema = z.object({ keys: z.array(z.string().max(80)).max(ALL_PORTAL_KEYS.length * 2) });

export async function GET() {
  const g = await requireAuth();
  if (g.ok === false) return guardResponse(g);
  try {
    return NextResponse.json({ ok: true, keys: await clientRoleKeys(), cards: PORTAL_CARDS }, { headers: { 'cache-control': 'no-store' } });
  } catch (err) {
    return accessErrorResponse(err, 'client_role_read_failed');
  }
}

export async function PUT(request: Request) {
  const g = noDemo(await requireAdmin());
  if (g.ok === false) return guardResponse(g);
  const body = await parseJsonBody(request, putSchema);
  if (body.ok === false) return NextResponse.json({ ok: false, error: body.error }, { status: body.status });
  try {
    return NextResponse.json({ ok: true, keys: await setClientRoleKeys(g.ctx, body.data.keys) });
  } catch (err) {
    return accessErrorResponse(err, 'client_role_save_failed');
  }
}
