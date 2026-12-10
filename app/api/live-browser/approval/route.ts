import { assistStaffGuard, guardFailure, json } from '@/lib/assist-agents/http';
import { liveBrowserError } from '@/lib/live-browser/http';
import { liveApprovalFor } from '@/lib/live-browser/start';

/**
 * GET /api/live-browser/approval?engagementId=&taskId= — the G13 approval table for "Before I
 * fill" (LB-05): each field key of the task's recipe with the SHA-256 of the value the agent would
 * type. "Fill now" sends it back with the start; the broker fills a page without a further click
 * only where the values are still the same. The answer also holds the Assist profile the hashes
 * were made from (the same body as the assist-profile route), so the screen shows exactly those
 * values. Staff in scope, the same roles as the assist-profile route.
 */
export async function GET(request: Request) {
  const guard = await assistStaffGuard();
  if (guard.ok === false) return guardFailure(guard);
  const params = new URL(request.url).searchParams;
  const engagementId = params.get('engagementId')?.trim() ?? '';
  const taskId = params.get('taskId')?.trim() ?? '';
  if (!engagementId || engagementId.length > 80 || !taskId || taskId.length > 40) return json({ ok: false, error: 'invalid_request' }, 400);
  try {
    const out = await liveApprovalFor(guard.ctx, engagementId, taskId);
    if (out.ok === false) return json({ ok: false, error: out.error }, out.status);
    return json({ ok: true, approved: out.approved, ...out.result });
  } catch (error) {
    return liveBrowserError(error, 'approval');
  }
}
