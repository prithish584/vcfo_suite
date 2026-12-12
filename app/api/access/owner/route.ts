import { NextResponse } from 'next/server';
import { z } from 'zod';
import { clearGuardLookups, requireSuperAdmin } from '@/auth/guards';
import { noDemo } from '@/lib/demo-logins';
import { parseJsonBody } from '@/lib/api/parse-body';
import { listSuperAdmins, promoteToSuperAdmin, stepDownFromSuperAdmin } from '@/db/repositories/access';
import { OWNER_POWERS } from '@/lib/access/owner';
import { accessErrorResponse, guardResponse } from '../_respond';

/**
 * Owner powers (docs/specs/access-control/ONE-APP.md). Only a super admin reaches this route.
 * GET lists the super admins and the owner-only powers. POST makes a firm admin a super admin,
 * or lets the caller step down to firm admin when another super admin remains.
 */

const actionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('promote'), userId: z.string().uuid() }),
  z.object({ action: z.literal('step_down') }),
]);

/** GET /api/access/owner — the super admins and the list of owner-only powers. */
export async function GET() {
  const g = await requireSuperAdmin();
  if (g.ok === false) return guardResponse(g);
  try {
    return NextResponse.json({ ok: true, superAdmins: await listSuperAdmins(g.ctx), powers: OWNER_POWERS });
  } catch (err) {
    return accessErrorResponse(err, 'owner_list_failed');
  }
}

/** POST /api/access/owner — promote a firm admin, or step down yourself. */
export async function POST(request: Request) {
  const g = noDemo(await requireSuperAdmin());
  if (g.ok === false) return guardResponse(g);
  const body = await parseJsonBody(request, actionSchema);
  if (body.ok === false) return NextResponse.json({ ok: false, error: body.error }, { status: body.status });
  try {
    if (body.data.action === 'promote') {
      const promoted = await promoteToSuperAdmin(g.ctx, body.data.userId);
      // The guard keeps each person's role for a few seconds; drop it so the change shows at once.
      clearGuardLookups();
      return NextResponse.json({ ok: true, promoted });
    }
    await stepDownFromSuperAdmin(g.ctx);
    clearGuardLookups();
    return NextResponse.json({ ok: true, steppedDown: true });
  } catch (err) {
    return accessErrorResponse(err, 'owner_action_failed');
  }
}
