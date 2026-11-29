import { assertSessionOwner } from '@/db/repositories/live-browser-sessions';
import { assistStaffGuard, guardFailure, json } from '@/lib/assist-agents/http';
import { isSessionId, liveBrowserError } from '@/lib/live-browser/http';
import { stopLiveSession } from '@/lib/live-browser/stop';

type RouteContext = { params: Promise<{ id: string }> };

/**
 * POST /api/live-browser/sessions/[id]/stop — end a session: the broker cancels the run, closes
 * the browser and deletes its profile. The person who started it, or an admin or manager in scope.
 * The session is closed in Suite even when the broker does not answer; the reaper retries the stop.
 */
export async function POST(_request: Request, context: RouteContext) {
  const guard = await assistStaffGuard();
  if (guard.ok === false) return guardFailure(guard);
  const { id } = await context.params;
  if (!isSessionId(id)) return json({ ok: false, error: 'not_found' }, 404);
  try {
    const session = await assertSessionOwner(guard.ctx, id);
    // The same three steps as the chat's cancel (`agentRunControls.cancel`), from one copy:
    // the cancel audit first, as the person who pressed Stop (B1), then the broker, then the end.
    if (session.open) await stopLiveSession(guard.ctx, session);
    return json({ ok: true });
  } catch (error) {
    return liveBrowserError(error, 'stop session');
  }
}
