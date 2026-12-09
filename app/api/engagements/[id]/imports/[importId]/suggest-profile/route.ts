import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAnyRole } from '@/auth/guards';
import { noDemo } from '@/lib/demo-logins';
import { parseJsonBody } from '@/lib/api/parse-body';
import { suggestProfileFromTracker } from '@/db/repositories/compliance-imports';
import { IMPORT_STAFF, importErrorResponse } from '../../_respond';

type RouteContext = { params: Promise<{ id: string; importId: string }> };

const suggestSchema = z.object({
  /** The filings to switch on, chosen from the ones the tracker names. Missing means all of them. */
  obligationIds: z.array(z.string().trim().min(1).max(100)).max(100).optional(),
});

/**
 * POST /api/engagements/:id/imports/:importId/suggest-profile: "Suggest profile from tracker".
 * Switches on (an `include` row, source `tracker`) each filing the tracker names, keeps rows set by
 * hand, rebuilds the calendar and checks the preview again. Admins and managers only.
 */
export async function POST(request: Request, context: RouteContext) {
  const guard = noDemo(await requireAnyRole(...IMPORT_STAFF));
  if (guard.ok === false) return NextResponse.json({ error: guard.error }, { status: guard.status });
  const [body, { id, importId }] = await Promise.all([parseJsonBody(request, suggestSchema), context.params]);
  if (body.ok === false) return NextResponse.json({ error: body.error }, { status: body.status });
  try {
    return NextResponse.json(await suggestProfileFromTracker(guard.ctx, id, importId, body.data.obligationIds));
  } catch (err) {
    return importErrorResponse(err, 'suggest_profile_failed');
  }
}
