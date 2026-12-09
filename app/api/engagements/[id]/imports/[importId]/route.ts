import { NextResponse } from 'next/server';
import { requireAnyRole } from '@/auth/guards';
import { noDemo } from '@/lib/demo-logins';
import { getTrackerImport, refreshTrackerImport } from '@/db/repositories/compliance-imports';
import { IMPORT_STAFF, importErrorResponse } from '../_respond';

type RouteContext = { params: Promise<{ id: string; importId: string }> };

/**
 * GET /api/engagements/:id/imports/:importId: the preview of one import, every row with its
 * outcome, and the publish progress. The page polls it while a publish runs.
 */
export async function GET(_request: Request, context: RouteContext) {
  const guard = await requireAnyRole(...IMPORT_STAFF);
  if (guard.ok === false) return NextResponse.json({ error: guard.error }, { status: guard.status });
  const { id, importId } = await context.params;
  const view = await getTrackerImport(guard.ctx, id, importId);
  if (!view) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  return NextResponse.json({ import: view });
}

/**
 * POST /api/engagements/:id/imports/:importId: checks a preview again against the firm aliases
 * and the calendar as they are now (after the profile or the calendar changed).
 */
export async function POST(_request: Request, context: RouteContext) {
  const guard = noDemo(await requireAnyRole(...IMPORT_STAFF));
  if (guard.ok === false) return NextResponse.json({ error: guard.error }, { status: guard.status });
  const { id, importId } = await context.params;
  try {
    return NextResponse.json({ import: await refreshTrackerImport(guard.ctx, id, importId) });
  } catch (err) {
    return importErrorResponse(err, 'import_refresh_failed');
  }
}
