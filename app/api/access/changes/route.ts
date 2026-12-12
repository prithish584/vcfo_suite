import { NextResponse } from 'next/server';
import { requireAdmin } from '@/auth/guards';
import { listAccessChanges } from '@/db/repositories/access';
import { accessErrorResponse, guardResponse } from '../_respond';

/** GET /api/access/changes — access changes waiting for the super admin (roles plus). */
export async function GET() {
  const g = await requireAdmin();
  if (g.ok === false) return guardResponse(g);
  try {
    return NextResponse.json({ ok: true, changes: await listAccessChanges(g.ctx, { status: 'pending' }) }, { headers: { 'cache-control': 'no-store' } });
  } catch (err) {
    return accessErrorResponse(err, 'access_changes_failed');
  }
}
