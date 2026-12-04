import 'server-only';

import type { AuthContext } from '@/auth/guards';
import { getAskChangesetSummary } from '@/db/repositories/ask-changesets';
import { getOwnAskRun } from '@/db/repositories/ask-runs';
import { askFlags } from '@/lib/ask/config';
import { ASK_AGENT_DECIDED_EVENT } from './types';

/**
 * Tells a waiting run that its card was decided. Called by the decide route after a person's click;
 * it never throws, so the card's own result is never held up. The job reads the outcome from the
 * card, so the event carries ids only.
 *
 * Returns the run id when the run is an agent run the person deciding owns, so the decide answer can
 * tell the chat panel to poll that run again; null otherwise.
 */
export async function notifyAgentDecision(ctx: AuthContext, changesetId: string): Promise<string | null> {
  if (!askFlags().agentLoop) return null;
  try {
    const summary = await getAskChangesetSummary(ctx, changesetId);
    const runId = summary?.changeset.runId;
    if (!runId) return null;
    try {
      const { inngest } = await import('@/jobs/client');
      await inngest.send({ name: ASK_AGENT_DECIDED_EVENT, data: { runId, changesetId } });
    } catch (error) {
      // No Inngest job is waiting (production has no keys), so the run carries on in this process.
      console.warn('[ask-agent] inngest unavailable; continuing the agent inline', error instanceof Error ? error.message.slice(0, 200) : error);
      const { continueAgentInline } = await import('./run');
      void continueAgentInline(runId, changesetId);
    }
    const run = await getOwnAskRun(ctx, runId).catch(() => null);
    return run?.kind === 'agent' ? runId : null;
  } catch (error) {
    console.error('[ask-agent] decision not sent', error instanceof Error ? error.message : error);
    return null;
  }
}
