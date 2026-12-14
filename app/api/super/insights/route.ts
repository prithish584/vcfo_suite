import { NextResponse } from 'next/server';
import { requireAdmin } from '@/auth/guards';
import { getSuperFirmInsights } from '@/db/repositories/super-overview';

/**
 * GET /api/super/insights — the scoped read behind the super admin Practice areas, Team,
 * Risks, Growth and Reports screens.
 *
 * Same door as `/api/super/overview`: `requireAdmin` plus the `firm_health.view` box
 * (docs/specs/access-control/ONE-APP.md). The repository asserts firm-wide scope again. Read-only.
 */
export async function GET() {
  const guard = await requireAdmin();
  if (guard.ok === false) {
    return NextResponse.json({ error: guard.error }, { status: guard.status });
  }

  const insights = await getSuperFirmInsights(guard.ctx);
  return NextResponse.json({ insights });
}
