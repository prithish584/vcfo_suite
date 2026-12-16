import 'server-only';

import { runInlineInTurn } from '@/lib/ask/inline-queue';
import type { AuthContext } from '@/auth/guards';
import type { AnswerEnvelope } from '@/data/ask/schema';
import { getAskChangesetSummary } from '@/db/repositories/ask-changesets';
import { appendAskMessage } from '@/db/repositories/ask-messages';
import { askRunActor, createAskRun, lockAskRun, updateAskRun, type AskRunRow } from '@/db/repositories/ask-runs';
import { systemRecordAskUsage } from '@/db/repositories/ask-usage';
import type { JsonValue } from '@/lib/ask/changeset/types';
import { defaultShellForRole } from '@/lib/ask/access';
import { askBudgets, askConfig, askFlags } from '@/lib/ask/config';
import { createRunContext, RUN_OVER_BUDGET_COPY } from '@/lib/ask/do/run-context';
import { isFillRequest } from '@/lib/ask/fill/intent';
import { maskIdentityNumbers } from '@/lib/ask/mask';
import { recallLikedExamples, recallMemories } from '@/lib/ask/memory/chat';
import { withExamples } from '@/lib/ask/memory/examples';
import { isSpecialistId, pickSpecialist } from '@/lib/ask/memory/specialist';
import type { LlmProvider } from '@/lib/ask/provider';
import { chatScope } from '@/lib/auth';
import { loadStaffData } from '@/lib/ask/tools/staff-data';
import type { StaffData } from '@/lib/ask/tools/staff';
import { templatePrompt } from '@/lib/ask/templates/registry';
import { myDayBase } from '@/lib/my-day/gather';
import { firmDisplayName } from '@/lib/shell/brand';
import { agentAnswerTool, closingAnswer, type AgentAnswerDeps } from './answer';
import { expireAgentCard } from './cancel';
import { newLoopState, pendingCards, resumeWithDecision, runAgentTurns, type AgentLoopInput } from './loop';
import { agentSystem } from './prompt';
import { planIsFill } from './plan-tool';
import { buildAgentTools } from './tools';
import { closeTrail, fetchDiagramEnabled } from '@/lib/ask/fetch-trail';
import { crewViewEnabled } from './crew';
import { priorTurns } from './prior-turns';
import { AGENT_WORKFLOW, ASK_AGENT_RUN_EVENT, type AgentRunState, type AgentSegmentResult } from './types';

/**
 * The agent run as the job drives it. Each function is one Inngest step: it rebuilds the person's
 * AuthContext from the run row (`askRunActor` reads the profile again), does its part and writes the
 * status and the state back through the ask-runs repository. Nothing here keeps memory between
 * steps; the run row is the only state.
 *
 *   start (chat)  ->  segment  ->  [card: waiting_approval]  ->  decided  ->  segment  -> ... -> done
 *                                         |
 *                                         +-- no decision within the window -> timed out -> cancelled
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);

const line = (text: string, extra: Partial<AnswerEnvelope> = {}): AnswerEnvelope => ({
  line: maskIdentityNumbers(text).slice(0, 1200),
  citations: [],
  actions: [],
  origin: 'work',
  depth: 'normal',
  ...extra,
});

export const AGENT_STARTED_COPY = 'I am working on this. You can close the panel; any change comes to you as a card first, and nothing is saved until you accept.';
/** What the chat says when the run starts working on the person's own screen (the in-app navigator). */
export const SCREEN_STARTED_COPY = 'I am doing this on your screen now. Watch the cursor; press Stop at any time.';
export const PLAN_SHOWN_COPY = 'Here is my plan. Nothing changes until you press Run, and each change still comes to you as a card.';

function readState(run: Pick<AskRunRow, 'state' | 'goal'>): AgentRunState {
  const raw = (run.state ?? {}) as unknown as Partial<AgentRunState>;
  return {
    progress: raw.progress ?? { done: 0, total: 0, label: 'Starting…' },
    files: [],
    groups: [],
    unplaced: [],
    instruction: raw.instruction ?? run.goal,
    ...(raw.answerMessageId ? { answerMessageId: raw.answerMessageId } : {}),
    // Read back only when it is still a catalog task, so a stale or forged id reads no playbook.
    ...(isSpecialistId(raw.specialist) ? { specialist: raw.specialist } : {}),
    agent: raw.agent ?? newLoopState(run.goal),
  };
}

const asJson = (state: AgentRunState) => state as unknown as JsonValue;

/**
 * Called by the chat for a request the cheap paths could not settle. Creates the run, records the
 * client on screen when there is one, and queues the job. Returns the line the chat shows, with
 * the run id so the panel polls its progress; null when the loop is off or the person is a client.
 */
export async function startAgentRun(
  ctx: AuthContext,
  input: { conversationId: string | null; message: string; engagementId?: string | null; onScreen?: string | null; agentId?: string | null },
): Promise<AnswerEnvelope | null> {
  const flags = askFlags();
  if (!flags.agentLoop || flags.killedPaths.has('agent_run') || ctx.role === 'client' || !input.conversationId) return null;
  const goal = input.message.trim().slice(0, 2000);
  const request = input.onScreen ? `${goal}\n\n(${input.onScreen})` : goal;
  // The specialist: the one a caller names (agents.start), else the one the request names by its form.
  const specialist = isSpecialistId(input.agentId) ? input.agentId : pickSpecialist(goal);
  const state: AgentRunState = {
    progress: { done: 0, total: askBudgets().runMaxTurns, label: 'Starting…' },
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
    budgetTokens: askBudgets().runMaxTokens,
    state: asJson(state),
  });
  // The client on screen is the run's context (its project notes), not a limit: the run may still
  // prepare changes for other clients, each checked against the person's own scope.
  if (input.engagementId) await lockAskRun(ctx, run.id, input.engagementId).catch(() => false);
  return queueAgentRun(ctx, run.id);
}

/**
 * Sends the run to the ask-run job and returns the line the chat shows; a run that cannot be queued
 * is marked failed. The plan route sends `ask/agent.plan-decided` instead, which starts the same job.
 */
export async function queueAgentRun(ctx: AuthContext, runId: string, event: string = ASK_AGENT_RUN_EVENT): Promise<AnswerEnvelope> {
  try {
    const { inngest } = await import('@/jobs/client');
    await inngest.send({ name: event, data: { runId, profileId: ctx.userId } });
  } catch (error) {
    // Production has no Inngest keys, so the run goes on in this process, as an auto fill does.
    console.warn('[ask-agent] inngest unavailable; running the agent inline', error instanceof Error ? error.message.slice(0, 200) : error);
    // One agent run per person at a time, as the Inngest job's concurrency key does.
    void runInlineInTurn(`agent:${ctx.userId}`, () => runAgentInline(runId));
  }
  return line(AGENT_STARTED_COPY, { runId });
}

/**
 * The ask-run job without Inngest: one segment runs in this process, turn after turn, until the run
 * answers, waits for a card or a plan, or stops. A card's decision continues it (`continueAgentInline`).
 */
export async function runAgentInline(runId: string): Promise<void> {
  try {
    await agentSegment(runId);
  } catch (error) {
    await failAgentRun(runId, error).catch((inner) => console.error('[ask-agent] inline failure not recorded', inner));
  }
}

/** A decided card on a run that has no Inngest job waiting: record the decision and carry on. */
export async function continueAgentInline(runId: string, changesetId: string): Promise<void> {
  try {
    await agentDecided(runId, changesetId);
  } catch (error) {
    await failAgentRun(runId, error).catch((inner) => console.error('[ask-agent] inline failure not recorded', inner));
    return;
  }
  await runAgentInline(runId);
}

async function say(ctx: AuthContext, run: Pick<AskRunRow, 'conversationId'>, answer: AnswerEnvelope): Promise<string | null> {
  if (!run.conversationId) return null;
  const message = await appendAskMessage(ctx, run.conversationId, { sender: 'assistant', text: answer.line, answer, origin: 'work', path: 'agent_run' });
  return message?.id ?? null;
}

/** One stretch of the loop: turns until it answers, needs a person, or reaches a cap. */
export async function agentSegment(runId: string): Promise<AgentSegmentResult> {
  const actor = await askRunActor(runId);
  if (!actor || actor.run.kind !== 'agent') return { kind: 'skipped' };
  const { ctx, run } = actor;
  if (run.status !== 'running') return { kind: 'skipped' };
  const state = readState(run);
  const total = askBudgets().runMaxTurns;
  const { result } = await driveAgent(ctx, run, state, {
    // The panel polls the run row, so the label is written there. The loop's own state is written once, at the end.
    // The crew rides along so the panel shows each hand-off as it happens.
    onTurn: (turns, label, crew, fetches) =>
      updateAskRun(ctx, runId, { state: asJson({ ...state, agent: { ...state.agent, crew, ...(fetches ? { fetches } : {}) }, progress: { done: turns, total, label } }) }),
    speak: true,
  });
  return result;
}

/** How one stretch of the loop is driven: by the job (it says its answer in the chat itself) or inline in the chat request. */
export interface DriveOptions {
  /** Called after each model turn with the progress label and the crew (who holds the work now). */
  onTurn: NonNullable<AgentLoopInput['onTurn']>;
  /** True when the run appends its own answer to the chat (the job); false when the caller sends the answer (inline). */
  speak: boolean;
  /** Stop and queue the ask-run job before a write or at the deadline (the inline agent). */
  handOver?: AgentLoopInput['handOver'];
}

/** Drives the loop from `state` until it answers, needs a person, or reaches a cap, and settles the run row. */
export async function driveAgent(
  ctx: AuthContext,
  run: AskRunRow,
  state: AgentRunState,
  options: DriveOptions,
): Promise<{ result: AgentSegmentResult; answer: AnswerEnvelope | null }> {
  const runId = run.id;
  const now = new Date();
  const config = askConfig();
  const budgets = askBudgets();
  const runCtx = createRunContext({ ctx, run, now });

  let staff: StaffData | null = null;
  const tools = await buildAgentTools({
    ctx,
    runId,
    conversationId: run.conversationId,
    engagementId: run.engagementId,
    agentId: state.specialist ?? null,
    now,
    approvalHours: budgets.agentApprovalHours,
    // The read tools' records: firm-wide for staff in chat (chatScope, loop/DECISIONS.md #8).
    loadStaff: async () => (staff ??= await loadStaffData(chatScope(ctx), now)),
    reader: runCtx.deps,
  });
  const shell = defaultShellForRole(ctx.role) ?? 'admin';
  // Firm rules in the cached block; the specialist's playbook, the project's and the person's own notes after it.
  // Then answers staff gave a thumbs up for similar questions, as examples of shape and detail.
  const memory = withExamples(await recallMemories(ctx, run.engagementId, state.specialist ?? null), await recallLikedExamples(ctx, run.engagementId, state.instruction ?? ''));
  const system = agentSystem({ firmName: firmDisplayName(), today: now.toISOString().slice(0, 10), memory, templates: templatePrompt(shell), navigator: tools.some((t) => t.kind === 'screen') });
  // The closing answer is checked like any chat answer, against this run's own read tool results.
  const answerDeps: AgentAnswerDeps = { shell, readToolNames: tools.filter((t) => t.kind === 'read').map((t) => t.definition.name), linkBase: myDayBase(ctx.role) };
  // Built on the first call, so a refusal (client data off, budget, no model) reaches the loop as a refusal.
  const provider: LlmProvider = { name: 'agent', complete: async (req) => (await runCtx.provider()).complete(req) };

  const { state: loop, outcome } = await runAgentTurns({
    state: state.agent,
    tools,
    provider,
    model: config.models.agent,
    system,
    maxTurns: budgets.runMaxTurns,
    answer: agentAnswerTool(answerDeps),
    plan: true,
    // A fill request skips the Run press: the fill card's Fill now is the only button the person needs.
    planRunsAtOnce: (plan) => planIsFill(plan, state.instruction, isFillRequest),
    onTurn: options.onTurn,
    ...(options.handOver ? { handOver: options.handOver } : {}),
  });
  const next: AgentRunState = { ...state, agent: loop, progress: { done: loop.turns, total: budgets.runMaxTurns, label: state.progress.label } };
  await updateAskRun(ctx, runId, { turns: loop.turns });
  const spend = runCtx.metered()?.spend() ?? [];
  await systemRecordAskUsage('agent_run', spend).catch((error) => console.error('[ask-agent] usage not recorded', error));

  // Phase 4: the person cancelled while this step worked. Say nothing more, and expire the cards it just made.
  const latest = await askRunActor(runId);
  if (latest?.run.status === 'cancelled') {
    for (const changesetId of pendingCards(loop)) await expireAgentCard(ctx, changesetId);
    return { result: { kind: 'skipped' }, answer: null };
  }

  // The agents panel stays on the message after the work (owner, 14 Dec 2026: "it should be there"):
  // the answer carries the run's hand-offs, so the chat shows them under it, also after a reload.
  const crew = crewViewEnabled(process.env) && loop.crew && loop.crew.handoffs.length > 0 ? loop.crew : null;
  // The fetch diagram stays on the message too, closed (no reading step left, no animation).
  const fetches = fetchDiagramEnabled(process.env) && loop.fetches && loop.fetches.steps.length > 0 ? closeTrail(loop.fetches) : null;
  const settle = async (said: AnswerEnvelope, status: string, label: string, error?: string) => {
    const answer: AnswerEnvelope = { ...said, ...(crew ? { crew } : {}), ...(fetches ? { fetches } : {}) };
    if (options.speak) {
      const messageId = await say(ctx, run, answer);
      if (messageId) next.answerMessageId = messageId;
    }
    next.progress = { ...next.progress, label };
    await runCtx.close(status, { state: asJson(next), ...(error ? { error } : {}) });
    return answer;
  };

  switch (outcome.kind) {
    case 'handover': {
      // The run stays open with every turn so far; the job reads this state and carries on from it.
      next.progress = { ...next.progress, label: 'Carrying on in the background…' };
      await runCtx.close('running', { state: asJson(next) });
      return { result: { kind: 'handover' }, answer: await queueAgentRun(ctx, runId) };
    }
    case 'screen': {
      // The run stays open (running) while the person's browser carries out the batch; the panel's
      // poll hands the batch to the browser, and the screen route carries the run on with the results.
      // Nothing is said in the chat for each batch, so the job stays quiet; the inline chat shows one line.
      next.progress = { ...next.progress, label: 'Working on your screen…' };
      await runCtx.close('running', { state: asJson(next) });
      return { result: { kind: 'screen' }, answer: line(SCREEN_STARTED_COPY, { runId }) };
    }
    case 'plan': {
      // Nothing has changed yet. The plan card's Run, Edit and Cancel go to the plan route with the run id.
      const plan = { goal: maskIdentityNumbers(outcome.plan.goal), steps: outcome.plan.steps.map((s) => ({ ...s, text: maskIdentityNumbers(s.text) })) };
      const answer = await settle(line(PLAN_SHOWN_COPY, { runId, plan }), 'waiting_approval', 'Waiting for you to run the plan');
      return { result: { kind: 'plan' }, answer };
    }
    case 'approval': {
      const answer = await settle(line(outcome.line || 'I prepared this. Nothing changes until you accept.', { changesetId: outcome.changesetId }), 'waiting_approval', 'Waiting for you to decide the card');
      return { result: { kind: 'approval', changesetId: outcome.changesetId }, answer };
    }
    case 'done':
      return { result: { kind: 'done' }, answer: await settle(closingAnswer(outcome, loop.messages, answerDeps), 'done', 'Done') };
    case 'max_turns':
      return {
        result: { kind: 'max_turns' },
        answer: await settle(line(`I stopped after ${loop.turns} steps, the most one request may take. What I prepared so far is kept.`), 'failed', 'Stopped at the step limit', 'turn limit'),
      };
    case 'over_budget':
      return { result: { kind: 'over_budget' }, answer: await settle(line(RUN_OVER_BUDGET_COPY), 'over_budget', 'Stopped at the budget') };
    case 'failed':
      return { result: { kind: 'failed' }, answer: await settle(line(`I could not finish this. ${outcome.error}`), 'failed', 'Stopped', outcome.error) };
  }
}

/** What the person did with the card, as the paused tool's result. Read from the card itself, never from the event. */
type DecidedRow = { status: string; label?: string | null; error?: string | null; heldReason?: string | null };

/** One line per row that failed or was held, so the agent can say why instead of "no reason". */
function rowReasons(rows: ReadonlyArray<DecidedRow>): string {
  const lines = rows
    .filter((r) => (r.status === 'failed' && r.error) || (r.status === 'held' && r.heldReason))
    .map((r) => `${r.label || 'A row'} ${r.status}: ${r.status === 'failed' ? r.error : r.heldReason}`);
  return lines.length ? ` Reasons: ${lines.join(' | ')} Tell the person this reason in plain words and what to change.` : '';
}

export function describeDecision(summary: { changeset: { status: string }; rows: ReadonlyArray<DecidedRow> } | null): string {
  if (!summary) return 'The card is no longer available. Nothing was changed. Do not prepare it again unless the person asks.';
  const count = (status: string) => summary.rows.filter((r) => r.status === status).length;
  const { status } = summary.changeset;
  if (status === 'rejected') return 'The person turned the card down. Nothing was changed. Do not prepare it again unless the person asks.';
  if (status === 'expired') return 'The card expired before anyone decided it. Nothing was changed.';
  return `The person decided the card (${status}). Applied: ${count('applied')}. Held: ${count('held')}. Failed: ${count('failed')}. Not accepted yet: ${count('proposed') + count('edited')}.${rowReasons(summary.rows)}`;
}

/** The card was decided: its outcome becomes the paused tool's result and the run carries on. */
export async function agentDecided(runId: string, changesetId: string): Promise<'resumed' | 'skipped'> {
  const actor = await askRunActor(runId);
  if (!actor || actor.run.kind !== 'agent') return 'skipped';
  const { ctx, run } = actor;
  const state = readState(run);
  if (run.status !== 'waiting_approval' || state.agent.pending?.changesetId !== changesetId) return 'skipped';
  // As the run's owner, so the outcome is what the card says now.
  const summary = await getAskChangesetSummary(ctx, changesetId).catch(() => null);
  let agent = resumeWithDecision(state.agent, describeDecision(summary));
  // The turn prepared more cards: one the person already decided while the run waited on another is
  // read now, because its decision event came before the job could wait for it.
  while (agent.pending) {
    const waiting = await getAskChangesetSummary(ctx, agent.pending.changesetId).catch(() => null);
    if (waiting && waiting.changeset.status === 'proposed') break;
    agent = resumeWithDecision(agent, describeDecision(waiting));
  }
  const next: AgentRunState = { ...state, agent, progress: { ...state.progress, label: 'Carrying on…' } };
  await updateAskRun(ctx, runId, { status: 'running', state: asJson(next) });
  return 'resumed';
}

/** No decision within the window: the run is cancelled and says so. The card expires with the window. */
export async function agentTimedOut(runId: string): Promise<'cancelled' | 'skipped'> {
  const actor = await askRunActor(runId);
  if (!actor || actor.run.kind !== 'agent' || actor.run.status !== 'waiting_approval') return 'skipped';
  const { ctx, run } = actor;
  const state = readState(run);
  const hours = askBudgets().agentApprovalHours;
  const messageId = await say(ctx, run, line(`I waited ${hours} hours for a decision on the card, so I stopped this request. Nothing more was changed. Ask again when you are ready.`));
  const next: AgentRunState = { ...state, ...(messageId ? { answerMessageId: messageId } : {}), progress: { ...state.progress, label: 'Cancelled: no decision in time' } };
  await updateAskRun(ctx, runId, { status: 'cancelled', error: 'approval timed out', state: asJson(next), finishedAt: new Date() });
  return 'cancelled';
}

/** The job gave up (retries spent, or too many pauses). */
export async function failAgentRun(runId: string, error: unknown, chatLine?: string): Promise<void> {
  const actor = await askRunActor(runId);
  if (!actor || actor.run.kind !== 'agent') return;
  const { ctx, run } = actor;
  if (run.status === 'done' || run.status === 'cancelled' || run.status === 'failed') return;
  const text = error instanceof Error ? error.message : String(error ?? 'failed');
  await say(ctx, run, line(chatLine ?? 'Something went wrong and I stopped this request. What I prepared so far is kept.')).catch(() => null);
  await updateAskRun(ctx, runId, { status: 'failed', error: text, finishedAt: new Date() });
}
