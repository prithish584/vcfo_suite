import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAnyRole } from '@/auth/guards';
import { noDemo } from '@/lib/demo-logins';
import { parseJsonBody } from '@/lib/api/parse-body';
import { reviewEvidence } from '@/db/repositories/compliance-evidence';
import { EVIDENCE_STAFF, evidenceErrorResponse } from '../_respond';

type RouteContext = { params: Promise<{ id: string }> };

const bodySchema = z.object({
  runId: z.string().uuid(),
  exclude: z.array(z.string().uuid()).max(5000).optional(),
  include: z.array(z.string().uuid()).max(5000).optional(),
  approve: z.boolean().optional(),
});

/**
 * POST /api/engagements/:id/evidence/approve: a manager or admin reviews a crawled list: leaves
 * files out (`exclude`), puts them back (`include`) and approves the list (`approve: true`). A
 * change after an approval withdraws it. Changes nothing on the calendar.
 */
export async function POST(request: Request, context: RouteContext) {
  const guard = noDemo(await requireAnyRole(...EVIDENCE_STAFF));
  if (guard.ok === false) return NextResponse.json({ error: guard.error }, { status: guard.status });
  const [body, { id }] = await Promise.all([parseJsonBody(request, bodySchema), context.params]);
  if (body.ok === false) return NextResponse.json({ error: body.error }, { status: body.status });
  try {
    const { runId, ...input } = body.data;
    return NextResponse.json({ run: await reviewEvidence(guard.ctx, id, runId, input) });
  } catch (err) {
    return evidenceErrorResponse(err, 'evidence_review_failed', guard.ctx);
  }
}
