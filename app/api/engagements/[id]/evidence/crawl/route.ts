import { after, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAnyRole } from '@/auth/guards';
import { noDemo } from '@/lib/demo-logins';
import { resumeEvidenceRun, startEvidenceCrawl } from '@/db/repositories/compliance-evidence';
import { queueEvidenceRun } from '@/jobs/compliance-evidence';
import { EVIDENCE_STAFF, evidenceErrorResponse } from '../_respond';

type RouteContext = { params: Promise<{ id: string }> };

const bodySchema = z.object({ runId: z.string().uuid().optional() });

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/**
 * POST /api/engagements/:id/evidence/crawl: reads the project's SharePoint evidence folder as the
 * person who asks. `{}` starts a new crawl; `{ runId }` resumes a run that stopped (a crawl, or for
 * a manager or admin an apply). It runs as the `compliance-evidence-run` job, or in this process
 * after the response when Inngest is missing; the page polls the run. SharePoint is only read.
 */
export async function POST(request: Request, context: RouteContext) {
  const guard = noDemo(await requireAnyRole(...EVIDENCE_STAFF));
  if (guard.ok === false) return NextResponse.json({ error: guard.error }, { status: guard.status });
  const { id } = await context.params;
  // An empty body starts a new crawl.
  const text = await request.text();
  const body = bodySchema.safeParse(text.trim() ? safeJson(text) : {});
  if (!body.success) return NextResponse.json({ error: body.error.issues[0]?.message || 'invalid_body' }, { status: 400 });
  try {
    const run = body.data.runId ? await resumeEvidenceRun(guard.ctx, id, body.data.runId) : await startEvidenceCrawl(guard.ctx, id);
    const via = await queueEvidenceRun(run.id, (task) => after(task));
    return NextResponse.json({ run, via });
  } catch (err) {
    return evidenceErrorResponse(err, 'evidence_crawl_failed', guard.ctx);
  }
}
