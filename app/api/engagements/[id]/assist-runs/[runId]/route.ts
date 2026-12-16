import { assistErrorResponse, assistStaffGuard, guardFailure, isRowId, json } from '@/lib/assist-agents/http';
import { getAgentRunOp } from '@/lib/assist-agents/run-ops';

type RouteContext = { params: Promise<{ id: string; runId: string }> };

/** GET /api/engagements/[id]/assist-runs/[runId] — one agent run, as staff see it. */
export async function GET(_request: Request, context: RouteContext) {
  const guard = await assistStaffGuard();
  if (guard.ok === false) return guardFailure(guard);
  const { id, runId } = await context.params;
  if (!isRowId(runId)) return json({ ok: false, error: 'not_found' }, 404);
  try {
    const out = await getAgentRunOp(guard.ctx, id, runId);
    return json(out.body, out.status);
  } catch (error) {
    return assistErrorResponse(error, 'get run');
  }
}
