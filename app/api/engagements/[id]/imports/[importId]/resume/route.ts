import { after, NextResponse } from 'next/server';
import { requireAnyRole } from '@/auth/guards';
import { noDemo } from '@/lib/demo-logins';
import { startTrackerPublish } from '@/db/repositories/compliance-imports';
import { queueTrackerPublish } from '@/jobs/compliance-import';
import { IMPORT_STAFF, importErrorResponse } from '../../_respond';

type RouteContext = { params: Promise<{ id: string; importId: string }> };

/**
 * POST /api/engagements/:id/imports/:importId/resume: a manager or admin carries on a publish
 * that failed or went quiet for ten minutes. Rows already handled are skipped, rows that failed
 * are tried again, and the person who resumes becomes the actor of the rest.
 */
export async function POST(_request: Request, context: RouteContext) {
  const guard = noDemo(await requireAnyRole(...IMPORT_STAFF));
  if (guard.ok === false) return NextResponse.json({ error: guard.error }, { status: guard.status });
  const { id, importId } = await context.params;
  try {
    const view = await startTrackerPublish(guard.ctx, id, importId, 'resume');
    const via = await queueTrackerPublish(view.id, (task) => after(task));
    return NextResponse.json({ import: view, via });
  } catch (err) {
    return importErrorResponse(err, 'resume_failed');
  }
}
