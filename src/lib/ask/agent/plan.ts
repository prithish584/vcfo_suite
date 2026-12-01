import 'server-only';

import type { AuthContext } from '@/auth/guards';
import { agentPlanSchema } from '@/data/ask/schema';
import { getOwnAskRun, updateAskRun } from '@/db/repositories/ask-runs';
import type { JsonValue } from '@/lib/ask/changeset/types';
import { cancelAgentRunByPerson } from './cancel';
import { resumeWithPlan } from './loop';
import { PLAN_APPROVED, planEdited } from './plan-tool';
import { queueAgentRun } from './run';
import { ASK_AGENT_PLAN_DECIDED_EVENT, type AgentPlan, type AgentRunState } from './types';

/**
 * The person decides a plan the agent showed (ask-general SPEC, Changes 4). The run waits at
 * `waiting_approval` with the plan in its state (`agent.plan`). Then:
 *
 *   - Run: the plan's tool result says "carry it out", the run is set running, and
 *     `ask/agent.plan-decided` starts the ask-run job, which carries on from the row;
 *   - Edit: as Run, but the result carries the person's edited steps instead;
 *   - Cancel: the existing Phase 4 cancel (the row is cancelled and the chat says so).
 *
 * Only the run's owner reaches it: `getOwnAskRun` returns null for anyone else's run, so the route
 * answers 404 exactly as for a run that does not exist.
 */

export type PlanDecision = { action: 'run' } | { action: 'edit'; plan: AgentPlan } | { action: 'cancel' };

export type PlanDecisionResult = 'running' | 'cancelled' | 'not_found' | 'not_waiting' | 'invalid';

export async function decidePlan(ctx: AuthContext, runId: string, decision: PlanDecision): Promise<PlanDecisionResult> {
  const run = await getOwnAskRun(ctx, runId);
  if (!run || run.kind !== 'agent') return 'not_found';
  const state = (run.state ?? {}) as unknown as Partial<AgentRunState>;
  if (run.status !== 'waiting_approval' || !state.agent?.plan) return decision.action === 'cancel' ? cancelled(ctx, runId) : 'not_waiting';
  if (decision.action === 'cancel') return cancelled(ctx, runId);

  let text = PLAN_APPROVED;
  if (decision.action === 'edit') {
    const edited = agentPlanSchema.safeParse(decision.plan);
    if (!edited.success) return 'invalid';
    text = planEdited(edited.data);
  }
  const next: AgentRunState = {
    ...(state as AgentRunState),
    agent: resumeWithPlan(state.agent, text),
    progress: { ...(state.progress ?? { done: 0, total: 0, label: '' }), label: 'Carrying out the plan…' },
  };
  await updateAskRun(ctx, runId, { status: 'running', state: next as unknown as JsonValue });
  // A run that cannot be queued is marked failed there, and its line says so in the chat.
  await queueAgentRun(ctx, runId, ASK_AGENT_PLAN_DECIDED_EVENT);
  return 'running';
}

async function cancelled(ctx: AuthContext, runId: string): Promise<PlanDecisionResult> {
  return (await cancelAgentRunByPerson(ctx, runId)) === 'cancelled' ? 'cancelled' : 'not_waiting';
}
