import { NextResponse } from 'next/server';
import { requireAnyRole } from '@/auth/guards';
import { getEvidenceState } from '@/db/repositories/compliance-evidence';
import { reconnectHref } from '@/lib/onboarding/evidence/sharepoint';
import { EVIDENCE_STAFF, evidenceErrorResponse } from './_respond';

type RouteContext = { params: Promise<{ id: string }> };

/**
 * GET /api/engagements/:id/evidence: the project's evidence step: the SharePoint evidence root,
 * the recent runs, and one run (the newest, or `?runId=`) with every file the crawl saw and what
 * the apply does or did with it. Staff who reach the project only. Reads the database only.
 */
export async function GET(request: Request, context: RouteContext) {
  const guard = await requireAnyRole(...EVIDENCE_STAFF);
  if (guard.ok === false) return NextResponse.json({ error: guard.error }, { status: guard.status });
  const { id } = await context.params;
  const runId = new URL(request.url).searchParams.get('runId');
  try {
    const state = await getEvidenceState(guard.ctx, id, runId);
    if (!state) return NextResponse.json({ error: 'not_found' }, { status: 404 });
    return NextResponse.json({ ...state, reconnectHref: reconnectHref(guard.ctx) });
  } catch (err) {
    return evidenceErrorResponse(err, 'evidence_read_failed', guard.ctx);
  }
}
