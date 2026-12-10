import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAnyRole } from '@/auth/guards';
import { noDemo } from '@/lib/demo-logins';
import { parseJsonBody } from '@/lib/api/parse-body';
import { markRestFiledOnDueDate } from '@/db/repositories/compliance-evidence';
import { EVIDENCE_STAFF, evidenceErrorResponse } from '../_respond';

type RouteContext = { params: Promise<{ id: string }> };

const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'invalid_month');
const bodySchema = z.object({ from: month, to: month, dryRun: z.boolean().optional(), includeWithProof: z.boolean().optional() });

/**
 * POST /api/engagements/:id/evidence/mark-rest: owner answer 6. A manager or admin marks the open
 * filings of a month range that have no proof and no filed date as filed on their due date, with
 * a note that says no proof was found. `includeWithProof: true` also marks filings whose proof showed
 * no filed date, with their own note. `dryRun: true` lists them and changes nothing. A filing not
 * due yet stays open, and a filed one is never touched.
 */
export async function POST(request: Request, context: RouteContext) {
  const guard = noDemo(await requireAnyRole(...EVIDENCE_STAFF));
  if (guard.ok === false) return NextResponse.json({ error: guard.error }, { status: guard.status });
  const [body, { id }] = await Promise.all([parseJsonBody(request, bodySchema), context.params]);
  if (body.ok === false) return NextResponse.json({ error: body.error }, { status: body.status });
  try {
    return NextResponse.json(await markRestFiledOnDueDate(guard.ctx, id, body.data));
  } catch (err) {
    return evidenceErrorResponse(err, 'evidence_mark_rest_failed', guard.ctx);
  }
}
