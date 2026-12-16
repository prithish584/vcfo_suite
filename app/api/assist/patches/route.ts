import { listPatches } from '@/db/repositories/assist-patches';
import { assistErrorResponse, assistStaffGuard, guardFailure, json } from '@/lib/assist-agents/http';
import { ASSIST_PATCH_STATUSES, type AssistPatchStatus } from '@/lib/assist-agents/types';

/** GET /api/assist/patches?status=&recipeId= — the review queue (a lead sees only their own proposals). */
export async function GET(request: Request) {
  const guard = await assistStaffGuard();
  if (guard.ok === false) return guardFailure(guard);
  const params = new URL(request.url).searchParams;
  const rawStatus = params.get('status');
  const status = ASSIST_PATCH_STATUSES.includes(rawStatus as AssistPatchStatus) ? (rawStatus as AssistPatchStatus) : undefined;
  try {
    return json({ ok: true, patches: await listPatches(guard.ctx, { status, recipeId: params.get('recipeId') ?? undefined }) });
  } catch (error) {
    return assistErrorResponse(error, 'list patches');
  }
}
