import 'server-only';

import type { AuthContext } from '@/auth/guards';
import type { AnswerEnvelope } from '@/data/ask/schema';
import { getAskChangesetForDecision, setAskChangesetStatus } from '@/db/repositories/ask-changesets';
import { appendAskMessage } from '@/db/repositories/ask-messages';
import { cancelAskRun } from '@/db/repositories/ask-runs';
import { pendingCards } from './loop';
import { ASK_AGENT_CANCELLED_EVENT, type AgentRunState } from './types';

/**
 * A PERSON CANCELS THEIR AGENT RUN (Phase 4 controls, `src/lib/agent-runs/controls.ts`). It reuses the
 * run's own state path: the row moves to `cancelled` (and `updateAskRun` never moves a cancelled run
 * again), so `agentSegment` and `agentDecided` skip it. Then:
 *   - every card the run waits on, if any, expires, so nothing it prepared can still be applied;
 *   - the chat says the run stopped;
 *   - `ask/agent.cancelled` is sent, and the job's `cancelOn` stops the Inngest run at its next step,
 *     including while it waits for the card.
 * A step that was already working finishes its model call, finds the run cancelled and writes nothing.
 */

export const AGENT_CANCELLED_COPY = 'I stopped this request as you asked. Nothing more will change.';

export type CancelAgentRunResult = 'cancelled' | 'not_open';

/** Expires one open card the person owns. Never throws: the cancel itself has already landed. */
export async function expireAgentCard(ctx: AuthContext, changesetId: string): Promise<void> {
  try {
    const found = await getAskChangesetForDecision(ctx, changesetId);
    if (found && found.owner && (found.changeset.status === 'proposed' || found.changeset.status === 'edited')) {
      await setAskChangesetStatus(ctx, found, 'expired');
    }
  } catch (error) {
    console.error('[ask-agent] card not expired on cancel', error instanceof Error ? error.message : error);
  }
}

export async function cancelAgentRunByPerson(ctx: AuthContext, runId: string): Promise<CancelAgentRunResult> {
  const before = await cancelAskRun(ctx, runId);
  if (!before) return 'not_open';
  const state = (before.state ?? {}) as unknown as Partial<AgentRunState>;
  for (const changesetId of pendingCards(state.agent)) await expireAgentCard(ctx, changesetId);
  if (before.conversationId) {
    const answer: AnswerEnvelope = { line: AGENT_CANCELLED_COPY, citations: [], actions: [], origin: 'work', depth: 'normal' };
    await appendAskMessage(ctx, before.conversationId, { sender: 'assistant', text: answer.line, answer, origin: 'work', path: 'agent_run' }).catch(() => null);
  }
  try {
    const { inngest } = await import('@/jobs/client');
    await inngest.send({ name: ASK_AGENT_CANCELLED_EVENT, data: { runId } });
  } catch (error) {
    // The row is cancelled, so the job skips every later step even without the event.
    console.error('[ask-agent] cancel event not sent', error instanceof Error ? error.message : error);
  }
  return 'cancelled';
}
