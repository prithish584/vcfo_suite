import 'server-only';

import type { AuthContext } from '@/auth/guards';
import { systemEndSession } from '@/db/repositories/live-browser-sessions';
import { auditLiveSession, auditLiveSessionChange, type LiveAuditSession } from './audit';
import { brokerPost } from './broker-client';

/**
 * Stop one open live session, as the person who pressed Stop (the route) or Cancel (the chat's
 * `agents.cancel`, through `agentRunControls`). One copy, so both write the same audit:
 *
 *   1. the cancel, first and as that person (B1): the broker's own end callback may land while the
 *      stop below is in flight, and then finds it already written;
 *   2. the broker's stop, which cancels the run, closes the browser and deletes its profile; a stop
 *      that is not delivered is logged and the reaper retries it;
 *   3. the end in Suite, whether or not the broker answered.
 *
 * The caller has already checked that the person may stop it (`assertSessionOwner`) and that it is open.
 */
export async function stopLiveSession(ctx: AuthContext, session: LiveAuditSession): Promise<void> {
  await auditLiveSession(ctx, { ...session, status: 'cancelled', endReason: 'cancelled' }, 'cancel', 'suite');
  await brokerPost(`/sessions/${session.id}/stop`, { sessionId: session.id, reason: 'cancelled' }).catch((error: Error) => console.error('[live-browser] stop not delivered', error.message));
  await auditLiveSessionChange(ctx, await systemEndSession(session.id, 'cancelled', 'Stopped in VCFO Suite.'), 'suite');
}
