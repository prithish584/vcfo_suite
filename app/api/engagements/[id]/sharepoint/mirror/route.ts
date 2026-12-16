import { NextResponse } from 'next/server';
import { requireAnyRole } from '@/auth/guards';
import { noDemo } from '@/lib/demo-logins';
import { recordAuditEvent } from '@/db/repositories/audit-events';
import { retrySharepointMirrors, sharepointMirrorSummary, systemDueMirrors } from '@/db/repositories/sharepoint-mirrors';
import { assertEngagementProgressCcAccess } from '@/lib/api/engagement-progress-cc-access';
import { sharepointMirrorEnabled } from '@/lib/sharepoint/app-token';
import { runAfterResponse } from '@/lib/sharepoint/mirror-upload';
import { queueMirrorRuns } from '@/lib/sharepoint/mirror-queue';

type RouteContext = { params: Promise<{ id: string }> };

const STAFF = ['super_admin', 'admin', 'manager', 'intern'] as const;

async function access(ctx: Parameters<typeof assertEngagementProgressCcAccess>[0], param: string) {
  const found = await assertEngagementProgressCcAccess(ctx, param);
  if (found.notFound) return { error: NextResponse.json({ error: 'not_found' }, { status: 404 }) };
  if (found.forbidden) return { error: NextResponse.json({ error: 'forbidden' }, { status: 403 }) };
  return { dbId: found.dbId };
}

/**
 * GET /api/engagements/:id/sharepoint/mirror: what the SharePoint upload mirror did for the project
 * (counts by status and the latest files). `enabled: false` while the app's own SharePoint access
 * is not switched on. Staff only.
 */
export async function GET(_request: Request, context: RouteContext) {
  const guard = await requireAnyRole(...STAFF);
  if (guard.ok === false) return NextResponse.json({ error: guard.error }, { status: guard.status });
  const found = await access(guard.ctx, (await context.params).id);
  if ('error' in found) return found.error;
  try {
    const summary = await sharepointMirrorSummary(guard.ctx, found.dbId);
    return NextResponse.json({ enabled: sharepointMirrorEnabled(), ...summary });
  } catch (error) {
    console.error('[sharepoint-mirror] summary failed', error instanceof Error ? error.message.slice(0, 200) : error);
    return NextResponse.json({ error: 'Could not read the SharePoint copies.' }, { status: 500 });
  }
}

/**
 * POST /api/engagements/:id/sharepoint/mirror: puts the project's failed and needs-folder copies
 * back in the queue and starts every copy that is due. Staff only; never for a demo login.
 */
export async function POST(_request: Request, context: RouteContext) {
  const guard = noDemo(await requireAnyRole(...STAFF));
  if (guard.ok === false) return NextResponse.json({ error: guard.error }, { status: guard.status });
  const found = await access(guard.ctx, (await context.params).id);
  if ('error' in found) return found.error;
  if (!sharepointMirrorEnabled()) return NextResponse.json({ error: 'SharePoint copies are not switched on yet.' }, { status: 409 });
  try {
    const retried = await retrySharepointMirrors(guard.ctx, found.dbId);
    const due = await systemDueMirrors(25, found.dbId);
    const started = await queueMirrorRuns([...new Set([...retried, ...due])], runAfterResponse);
    if (retried.length) {
      await recordAuditEvent(guard.ctx, {
        engagementId: found.dbId,
        action: 'sharepoint.mirror_retry',
        summary: `Retried ${retried.length} SharePoint ${retried.length === 1 ? 'copy' : 'copies'}`,
      });
    }
    return NextResponse.json({ ok: true, retried: retried.length, started });
  } catch (error) {
    console.error('[sharepoint-mirror] retry failed', error instanceof Error ? error.message.slice(0, 200) : error);
    return NextResponse.json({ error: 'Could not retry the SharePoint copies.' }, { status: 500 });
  }
}
