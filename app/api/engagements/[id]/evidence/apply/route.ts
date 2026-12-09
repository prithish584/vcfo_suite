import { after, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAnyRole } from '@/auth/guards';
import { noDemo } from '@/lib/demo-logins';
import { parseJsonBody } from '@/lib/api/parse-body';
import { resumeEvidenceRun, startEvidenceApply } from '@/db/repositories/compliance-evidence';
import { queueEvidenceRun } from '@/jobs/compliance-evidence';
import { EVIDENCE_STAFF, evidenceErrorResponse } from '../_respond';

type RouteContext = { params: Promise<{ id: string }> };

const bodySchema = z.object({ runId: z.string().uuid(), resume: z.boolean().optional() });

/**
 * POST /api/engagements/:id/evidence/apply: a manager or admin applies an approved list, or
 * resumes an apply that stopped (`resume: true`). The calendar is built first; then each file is
 * copied into the app with its SharePoint link, empty ARNs and amounts are filled, and a filing is
 * marked filed only where it is not filed yet. A different existing date is a conflict and is
 * never overwritten. It runs as the person who pressed Apply, as the `compliance-evidence-run`
 * job or in this process after the response; the page polls the run. Nothing is sent to anyone.
 */
export async function POST(request: Request, context: RouteContext) {
  const guard = noDemo(await requireAnyRole(...EVIDENCE_STAFF));
  if (guard.ok === false) return NextResponse.json({ error: guard.error }, { status: guard.status });
  const [body, { id }] = await Promise.all([parseJsonBody(request, bodySchema), context.params]);
  if (body.ok === false) return NextResponse.json({ error: body.error }, { status: body.status });
  try {
    const run = body.data.resume ? await resumeEvidenceRun(guard.ctx, id, body.data.runId) : await startEvidenceApply(guard.ctx, id, body.data.runId);
    const via = await queueEvidenceRun(run.id, (task) => after(task));
    return NextResponse.json({ run, via });
  } catch (err) {
    return evidenceErrorResponse(err, 'evidence_apply_failed', guard.ctx);
  }
}
