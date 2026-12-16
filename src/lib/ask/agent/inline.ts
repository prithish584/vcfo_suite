import 'server-only';

import type { AuthContext } from '@/auth/guards';
import type { AnswerEnvelope } from '@/data/ask/schema';
import { askRunActor, createAskRun, lockAskRun } from '@/db/repositories/ask-runs';
import type { JsonValue } from '@/lib/ask/changeset/types';
import { askBudgets, askFlags } from '@/lib/ask/config';
import type { DoEvent } from '@/lib/ask/do/run-context';
import { isSpecialistId, pickSpecialist } from '@/lib/ask/memory/specialist';
import { fetchDiagramEnabled } from '@/lib/ask/fetch-trail';
import { crewViewEnabled } from './crew';
import { newLoopState } from './loop';
import { priorTurns } from './prior-turns';
import { driveAgent } from './run';
import { AGENT_WORKFLOW, type AgentRunState } from './types';

/**
 * The inline agent (ask-general SPEC, Changes 2): the same loop the ask-run job drives, run inside
 * the chat request so a question that needs only reads is answered in the chat stream, with no
 * background job and no polling. Each model turn streams its label through the chat's `emit` as a
 * progress event. The run still gets an `ask_runs` row, so its turns, spend and tool cards are kept
 * exactly as a job run keeps them.
 *
 * Every tool is offered, but no write runs inside the request: a turn that calls an action tool,
 * or any turn that ends after 20 seconds, hands the run over to the ask-run job. The run row keeps
 * every turn so far, the job carries on from it, and the chat gets the run line so the panel shows
 * the run block. The loop is seeded with the last twenty turns of the conversation, so a
 * follow-up such as "for all" is read against what came before.
 */

/** After this long the inline run hands over to the ask-run job (SPEC, Changes 2). */
export const INLINE_HAND_OVER_MS = 20_000;

export interface InlineAgentInput {
  conversationId: string | null;
  message: string;
  engagementId?: string | null;
  onScreen?: string | null;
  agentId?: string | null;
}

/**
 * Runs the agent inside the chat request and returns the answer for the chat to send. Returns null
 * when the loop is off, the person is a client, or there is no conversation, so the caller falls
 * back to its other paths.
 */
export async function runInlineAgent(ctx: AuthContext, input: InlineAgentInput, emit: (event: DoEvent) => void): Promise<AnswerEnvelope | null> {
  const flags = askFlags();
  if (!flags.agentLoop || flags.killedPaths.has('agent_run') || ctx.role === 'client' || !input.conversationId) return null;
  const goal = input.message.trim().slice(0, 2000);
  const request = input.onScreen ? `${goal}\n\n(${input.onScreen})` : goal;
  const specialist = isSpecialistId(input.agentId) ? input.agentId : pickSpecialist(goal);
  const budgets = askBudgets();
  const state: AgentRunState = {
    progress: { done: 0, total: budgets.runMaxTurns, label: 'Starting…' },
    files: [],
    groups: [],
    unplaced: [],
    instruction: goal,
    ...(specialist ? { specialist } : {}),
    agent: newLoopState(request, await priorTurns(ctx, input.conversationId, goal)),
  };
  const run = await createAskRun(ctx, {
    conversationId: input.conversationId,
    workflow: AGENT_WORKFLOW,
    kind: 'agent',
    goal,
    budgetTokens: budgets.runMaxTokens,
    state: state as unknown as JsonValue,
  });
  let row = run;
  // The client on screen is context (its project notes), not a limit; the row is read back so the run carries the project's own id.
  if (input.engagementId && (await lockAskRun(ctx, run.id, input.engagementId).catch(() => false))) row = (await askRunActor(run.id))?.run ?? run;
  const showCrew = crewViewEnabled(process.env);
  const showFetches = fetchDiagramEnabled(process.env);
  const { answer } = await driveAgent(ctx, row, state, {
    // The crew panel animates each hand-off as the stream reports it (ASK_AGENT_CREW_VIEW=off hides it).
    // The fetch diagram draws each read as it starts and as it comes back (ASK_FETCH_DIAGRAM=off hides it).
    onTurn: (_turns, label, crew, fetches) =>
      emit({ type: 'progress', runId: run.id, label, ...(showCrew ? { crew } : {}), ...(showFetches && fetches ? { fetches } : {}) }),
    speak: false,
    handOver: { beforeWrite: true, deadline: Date.now() + INLINE_HAND_OVER_MS },
  });
  return answer;
}
