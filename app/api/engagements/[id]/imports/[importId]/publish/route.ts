import { after, NextResponse } from 'next/server';
import { requireAnyRole } from '@/auth/guards';
import { noDemo } from '@/lib/demo-logins';
import { startTrackerPublish } from '@/db/repositories/compliance-imports';
import { queueTrackerPublish } from '@/jobs/compliance-import';
import { IMPORT_STAFF, importErrorResponse } from '../../_respond';

type RouteContext = { params: Promise<{ id: string; importId: string }> };

/**
 * POST /api/engagements/:id/imports/:importId/publish: a manager or admin publishes a preview.
 * The calendar is built first, then each matched row with a filed date marks its filing filed, as
 * the person who pressed Publish. It runs as the `compliance-import-publish` job, or in this
 * process after the response when Inngest is missing; the page polls the import for progress.
 * Nothing is sent to anyone.
 */
export async function POST(_request: Request, context: RouteContext) {
  const guard = noDemo(await requireAnyRole(...IMPORT_STAFF));
  if (guard.ok === false) return NextResponse.json({ error: guard.error }, { status: guard.status });
  const { id, importId } = await context.params;
  try {
    const view = await startTrackerPublish(guard.ctx, id, importId, 'publish');
    const via = await queueTrackerPublish(view.id, (task) => after(task));
    return NextResponse.json({ import: view, via });
  } catch (err) {
    return importErrorResponse(err, 'publish_failed');
  }
}
