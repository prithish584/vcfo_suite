import { NextResponse } from 'next/server';
import { requireAdmin } from '@/auth/guards';
import { getSuperAdminOverview } from '@/db/repositories/super-overview';

/**
 * GET /api/super/overview — the single scoped read behind the super admin
 * observatory.
 *
 * The door is `requireAdmin` plus the `firm_health.view` box, which the guard
 * reads from the catalog (docs/specs/access-control/ONE-APP.md). The super admin
 * holds it; a firm admin only when the super admin ticks it; every other role
 * gets 403. The repository asserts firm-wide scope again on its own.
 *
 * Read-only. There is no POST/PATCH on this surface (context §3: observatory).
 */
export async function GET() {
  const guard = await requireAdmin();
  if (guard.ok === false) {
    return NextResponse.json({ error: guard.error }, { status: guard.status });
  }

  const overview = await getSuperAdminOverview(guard.ctx);
  return NextResponse.json({ overview });
}
