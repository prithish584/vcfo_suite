import type { LlmProvider, LlmSystemBlock, LlmTool } from '@/lib/ask/provider';
import { SCREEN_BATCH_MAX, type ScreenBatchStep } from '@/lib/navigator/types';
import { fetchStepOf, startedStep, withSteps, type FetchStep, type FetchTrail } from '@/lib/ask/fetch-trail';
import { type AgentCrew, type CrewCall, crewAfterTurn } from './crew';
import { parsePlan, PLAN_AUTO_RUN, PLAN_FILL_RUN, PLAN_WAITING, planHasWrites, SHOW_PLAN_TOOL, showPlanDefinition } from './plan-tool';
import type { AgentAnswerTool, AgentLoopState, AgentOutcome, AgentPlan, AgentTool, AgentToolResultBlock } from './types';

/**
 * The orchestrator: one model plans, calls tools and reacts to their results until it answers, a
 * change needs a person, or a cap is reached. It is pure apart from the provider and the tools it is
 * given, so the job can run it inside an Inngest step and the tests can run it with a mock model.
 *
 *   - Turns are capped by `maxTurns`, counted across every invocation of the run (the count is in the state).
 *   - Tokens are capped by the provider: the run context refuses a call past the run's budget with
 *     `RunOverBudget`, and the loop stops with `over_budget`.
 *   - A write never runs here. An action tool that needs approval prepares a card and returns
 *     `approval`; every other call of that turn still runs (more cards included), then the loop stops
 *     with their results kept. The run waits on its cards one after another, and `resumeWithDecision`
 *     adds each person's decision as the result of the calls that made that card.
 *   - With `plan` on, the model may call `show_plan`. A read-only plan runs at once; a plan with a
 *     write stops the loop with the `plan` outcome before any change, and `resumeWithPlan` adds the
 *     person's Run (or edited plan) as the tool's result.
 *   - A screen tool (the in-app navigator) returns a step for the person's browser. The turn's steps
 *     are saved as one batch and the loop stops with `screen`; `resumeWithScreen` adds what the
 *     browser did as the results of those calls. Screen steps never share a turn with a card or a
 *     plan with writes: those calls go back with an error so the model asks again in its own turn.
 */

/** A tool result longer than this is cut, so the state row and the next prompt stay small. */
export const TOOL_RESULT_MAX = 12_000;
const MAX_OUTPUT_TOKENS = 4_096;

export interface AgentLoopInput {
  state: AgentLoopState;
  tools: readonly AgentTool[];
  provider: LlmProvider;
  model: string;
  system: LlmSystemBlock[];
  maxTurns: number;
  /**
   * Called after each model turn, for the progress line, the crew panel (who holds the work now) and
   * the fetch diagram (the reads so far; this turn's reads show as reading).
   */
  onTurn?: (turns: number, label: string, crew: AgentCrew, fetches?: FetchTrail) => void | Promise<void>;
  /** The closing tool (render_answer). Without it the loop closes on the model's plain text. */
  answer?: AgentAnswerTool;
  /** Offer `show_plan` and stop on a plan with writes (the chat's runs do; older callers do not). */
  plan?: boolean;
  /**
   * A plan with writes that needs no Run, for example a fill request: it is shown and runs at once,
   * because the fill itself still comes to the person as a card they press Fill now on.
   */
  planRunsAtOnce?: (plan: AgentPlan) => boolean;
  /**
   * When to stop and hand the run to the background job (the inline agent sets this; the job does
   * not). `beforeWrite` stops on a turn that calls an action tool, before that tool runs, so the
   * job prepares the change. `deadline` (epoch ms, read with `now`) stops after a turn whose tools
   * have all run. Either way the state keeps every turn, so the job carries on from it.
   */
  handOver?: { beforeWrite?: boolean; deadline?: number; now?: () => number };
}

function clip(text: string): string {
  return text.length > TOOL_RESULT_MAX ? `${text.slice(0, TOOL_RESULT_MAX)}… (cut)` : text;
}

/** The tool list for the request, with the cache breakpoint on the last tool so the list is cached per role. */
export function toolDefinitions(tools: readonly AgentTool[], answer?: LlmTool, plan = false): LlmTool[] {
  const all = [...tools.map((t) => t.definition), ...(plan ? [showPlanDefinition] : []), ...(answer ? [answer] : [])];
  return all.map((t, i) => (i === all.length - 1 ? { ...t, cache_control: { type: 'ephemeral' as const } } : t));
}

/** A label for the progress line from the tools a turn called. */
function turnLabel(tools: readonly AgentTool[], names: readonly string[]): string {
  if (names.length === 0) return 'Writing the answer…';
  if (names.includes(SHOW_PLAN_TOOL)) return 'Planning the work…';
  const kinds = new Set(names.map((n) => tools.find((t) => t.definition.name === n)?.kind));
  if (kinds.has('action')) return 'Preparing a change…';
  if (kinds.has('screen')) return 'Working on your screen…';
  if (kinds.has('memory')) return 'Checking what the firm taught me…';
  return 'Looking things up…';
}

/** One tool call of a model turn, as the loop reads it from a response or from the saved state. */
interface ToolUse {
  type: 'tool_use';
  id: string;
  name: string;
  input: unknown;
}

const isToolUse = (block: { type: string }): block is ToolUse => block.type === 'tool_use';

/** The tool calls of the last message when it is a model turn whose tools have not run yet (a turn handed over before a write). */
function unansweredUses(messages: AgentLoopState['messages']): ToolUse[] {
  const last = messages.at(-1);
  if (!last || last.role !== 'assistant' || typeof last.content === 'string') return [];
  return (last.content as { type: string }[]).filter(isToolUse);
}

export async function runAgentTurns(input: AgentLoopInput): Promise<{ state: AgentLoopState; outcome: AgentOutcome }> {
  const state: AgentLoopState = { ...input.state, messages: [...input.state.messages] };
  if (state.pending) return { state, outcome: { kind: 'approval', changesetId: state.pending.changesetId, line: state.pending.line ?? '' } };
  if (state.plan) return { state, outcome: { kind: 'plan', plan: state.plan.plan } };
  if (state.screen) return { state, outcome: { kind: 'screen', batchId: state.screen.batchId } };
  const byName = new Map(input.tools.map((t) => [t.definition.name, t]));
  const tools = toolDefinitions(input.tools, input.answer?.definition, input.plan === true);
  const answerName = input.answer?.definition.name;
  const now = input.handOver?.now ?? Date.now;
  let retried = false;
  // The first show_plan call of a turn whose plan has a write step; the loop stops there.
  const parkedPlan = (uses: readonly ToolUse[]): { use: ToolUse; plan: AgentPlan } | null => {
    if (!input.plan) return null;
    for (const use of uses) {
      if (use.name !== SHOW_PLAN_TOOL) continue;
      const plan = parsePlan(use.input);
      if (plan && planHasWrites(plan) && !input.planRunsAtOnce?.(plan)) return { use, plan };
    }
    return null;
  };
  // A run handed over before a write starts by running that turn's tools; the model is not asked again.
  let carried = unansweredUses(state.messages);

  while (true) {
    let uses: ToolUse[];
    if (carried.length > 0) {
      uses = carried;
      carried = [];
    } else {
      if (state.turns >= input.maxTurns) return { state, outcome: { kind: 'max_turns' } };
      let response;
      try {
        response = await input.provider.complete({ model: input.model, maxTokens: MAX_OUTPUT_TOKENS, system: input.system, messages: state.messages, tools });
      } catch (error) {
        const name = error instanceof Error ? error.name : '';
        if (name === 'RunOverBudget') return { state, outcome: { kind: 'over_budget' } };
        if (name === 'ReadRefused') return { state, outcome: { kind: 'failed', error: (error as Error).message } };
        throw error;
      }
      state.turns += 1;
      if (response.stopReason === 'refusal') return { state, outcome: { kind: 'failed', error: 'The model declined this request.' } };

      state.messages.push({ role: 'assistant', content: response.content });
      uses = (response.content as { type: string }[]).filter(isToolUse);
      // The crew: each tool this turn calls hands the work to its agent; the answer brings it back to VCFO.
      state.crew = crewAfterTurn(state.crew, crewCalls(uses, byName, answerName), state.turns, new Date(now()));
      // The fetch diagram: this turn's reads join the trail as "reading" before they run.
      state.fetches = fetchesOfTurn(fetchesBefore(state), uses, byName, new Map());
      await input.onTurn?.(state.turns, turnLabel(input.tools, uses.map((u) => u.name).filter((n) => n !== answerName)), state.crew, state.fetches);
      if (uses.length === 0) {
        const text = response.content
          .map((b) => (b.type === 'text' ? b.text : ''))
          .join('\n')
          .trim();
        return { state, outcome: { kind: 'done', text } };
      }
      // A turn that shows a plan with writes stops at the plan instead, so nothing is handed over yet.
      if (input.handOver?.beforeWrite && !parkedPlan(uses) && uses.some((u) => byName.get(u.name)?.kind === 'action')) return { state, outcome: { kind: 'handover' } };
    }

    // A plan with writes in this turn: no change of the same turn runs, and the loop stops at the plan.
    const waiting = parkedPlan(uses);

    // The trail before this turn's reads, and each read's finished step, so the trail stays right on an early stop.
    const trailBefore = fetchesBefore(state);
    const finished = new Map<string, FetchStep>();
    const results: AgentToolResultBlock[] = [];
    // The cards this turn prepared, in order; calls that added rows to the same card share it.
    const cards: PendingCard[] = [];
    // The steps this turn asked the person's browser to carry out, in order.
    const screenSteps: ScreenBatchStep[] = [];
    for (const use of uses) {
      if (input.plan && use.name === SHOW_PLAN_TOOL) {
        if (waiting && waiting.use.id === use.id) continue;
        const plan = parsePlan(use.input);
        results.push(
          plan
            ? { type: 'tool_result', tool_use_id: use.id, content: waiting ? 'Only one plan is shown at a time.' : planHasWrites(plan) ? PLAN_FILL_RUN : PLAN_AUTO_RUN }
            : { type: 'tool_result', tool_use_id: use.id, is_error: true, content: 'The plan was malformed: send a goal and 1 to 20 steps, each with text and kind read or write.' },
        );
        continue;
      }
      if (input.answer && use.name === answerName) {
        // The closing answer, checked against this run's tool results; one retry with the reasons.
        const verdict = input.answer.check(use.input, state.messages);
        if (verdict.ok === true) return { state, outcome: { kind: 'done', text: verdict.answer.line, answer: verdict.answer } };
        // Twice rejected: its line goes on as plain text, which the run checks again before saying it.
        if (retried) {
          const line = (use.input as { line?: unknown } | null)?.line;
          return { state, outcome: { kind: 'done', text: typeof line === 'string' ? line : '' } };
        }
        retried = true;
        results.push({ type: 'tool_result', tool_use_id: use.id, is_error: true, content: `The answer was rejected: ${verdict.errors.join('; ')}. Fix these and call ${answerName} again.` });
        continue;
      }
      const tool = byName.get(use.name);
      if (!tool) {
        results.push({ type: 'tool_result', tool_use_id: use.id, is_error: true, content: 'Unknown tool.' });
        continue;
      }
      if (waiting && (tool.kind === 'action' || tool.kind === 'screen')) {
        results.push({ type: 'tool_result', tool_use_id: use.id, is_error: true, content: PLAN_WAITING });
        continue;
      }
      if (tool.kind === 'screen' && screenSteps.length >= SCREEN_BATCH_MAX) {
        results.push({ type: 'tool_result', tool_use_id: use.id, is_error: true, content: `Not done: at most ${SCREEN_BATCH_MAX} screen steps a turn. Read the screen, then ask for the next steps.` });
        continue;
      }
      let output;
      try {
        output = await tool.run((use.input ?? {}) as Record<string, unknown>, { turn: state.turns });
      } catch (error) {
        console.warn('[ask-agent] tool failed', use.name, error instanceof Error ? error.message : error);
        output = { content: 'The tool failed.', isError: true };
      }
      if (tool.kind === 'read') {
        const step = fetchStepOf({ name: use.name, input: (use.input ?? {}) as Record<string, unknown>, result: output.content, isError: output.isError });
        if (step) {
          finished.set(use.id, step);
          state.fetches = fetchesOfTurn(trailBefore, uses, byName, finished);
        }
      }
      if (output.approval) {
        const { changesetId, line } = output.approval;
        const same = cards.find((c) => c.changesetId === changesetId);
        if (same) same.toolUseIds.push(use.id);
        else cards.push({ changesetId, toolUseIds: [use.id], line });
        continue;
      }
      if (output.screen && !output.isError) {
        screenSteps.push({ toolUseId: use.id, step: output.screen });
        continue;
      }
      results.push({ type: 'tool_result', tool_use_id: use.id, content: clip(output.content), ...(output.isError ? { is_error: true } : {}) });
    }
    if (waiting) {
      state.plan = { toolUseId: waiting.use.id, plan: waiting.plan, results };
      return { state, outcome: { kind: 'plan', plan: waiting.plan } };
    }
    if (cards.length > 0) {
      // A card and screen steps never wait together: the steps go back to the model to ask again after the card.
      for (const { toolUseId } of screenSteps) results.push({ type: 'tool_result', tool_use_id: toolUseId, is_error: true, content: SCREEN_WITH_CARD });
      state.pending = waitOn(cards[0]!, cards.slice(1), results);
      return { state, outcome: { kind: 'approval', changesetId: cards[0]!.changesetId, line: cards[0]!.line } };
    }
    if (screenSteps.length > 0) {
      const batchId = `${state.turns}-${screenSteps[0]!.toolUseId}`;
      state.screen = { batchId, steps: screenSteps, results };
      return { state, outcome: { kind: 'screen', batchId } };
    }
    // All tool results of one turn go back in a single user message.
    state.messages.push({ role: 'user', content: results });
    if (input.handOver?.deadline !== undefined && now() >= input.handOver.deadline) return { state, outcome: { kind: 'handover' } };
  }
}

/** The trail without the reads still marked reading (those are the current turn's, added again). */
function fetchesBefore(state: AgentLoopState): FetchTrail | undefined {
  if (!state.fetches) return undefined;
  return { ...state.fetches, steps: state.fetches.steps.filter((s) => s.status !== 'reading') };
}

/** The trail with this turn's reads: finished ones as they came back, the rest as reading. */
function fetchesOfTurn(before: FetchTrail | undefined, uses: readonly ToolUse[], byName: ReadonlyMap<string, AgentTool>, finished: ReadonlyMap<string, FetchStep>): FetchTrail | undefined {
  const steps: FetchStep[] = [];
  for (const use of uses) {
    if (byName.get(use.name)?.kind !== 'read') continue;
    const step = finished.get(use.id) ?? startedStep(use.name, (use.input ?? {}) as Record<string, unknown>);
    if (step) steps.push(step);
  }
  if (!before && steps.length === 0) return undefined;
  return withSteps(before, steps);
}

/** A turn's calls as the crew reads them; a turn with no calls is the closing answer. */
function crewCalls(uses: readonly ToolUse[], byName: ReadonlyMap<string, AgentTool>, answerName: string | undefined): CrewCall[] {
  if (uses.length === 0) return [{ kind: 'answer' }];
  const calls: CrewCall[] = [];
  for (const use of uses) {
    if (use.name === answerName) calls.push({ kind: 'answer' });
    else if (use.name === SHOW_PLAN_TOOL) calls.push({ kind: 'plan' });
    else {
      const tool = byName.get(use.name);
      // Screen steps are VCFO's own work on the person's screen, so they hand the work to no one.
      if (tool && tool.kind !== 'screen') calls.push({ kind: tool.kind, source: tool.source, name: use.name });
    }
  }
  return calls;
}

const SCREEN_WITH_CARD = 'Not done: a change card is waiting in this turn. Ask for screen steps in a turn of their own, after the card is decided.';

/** One card a turn prepared and the tool calls that put rows on it. */
interface PendingCard {
  changesetId: string;
  toolUseIds: string[];
  line: string;
}

function waitOn(card: PendingCard, next: PendingCard[], results: AgentToolResultBlock[]): NonNullable<AgentLoopState['pending']> {
  const [toolUseId, ...also] = card.toolUseIds;
  return { toolUseId: toolUseId!, changesetId: card.changesetId, results, line: card.line, ...(also.length ? { also } : {}), ...(next.length ? { next } : {}) };
}

/**
 * Adds the person's decision on the card the run waits on as the result of every call that made it.
 * When the same turn prepared more cards, the run then waits on the next one; once the last is
 * decided, all results of the turn go back to the model together.
 */
export function resumeWithDecision(state: AgentLoopState, decision: string): AgentLoopState {
  if (!state.pending) return state;
  const { toolUseId, also = [], next = [] } = state.pending;
  const results = [...state.pending.results, ...[toolUseId, ...also].map((id): AgentToolResultBlock => ({ type: 'tool_result', tool_use_id: id, content: decision }))];
  if (next.length > 0) return { ...state, pending: waitOn(next[0]!, next.slice(1), results) };
  return { ...state, pending: null, messages: [...state.messages, { role: 'user', content: results }] };
}

/** Every card the run still waits on, the current one first. */
export function pendingCards(state: Pick<AgentLoopState, 'pending'> | undefined): string[] {
  const pending = state?.pending;
  return pending ? [pending.changesetId, ...(pending.next ?? []).map((c) => c.changesetId)] : [];
}

/** Adds the person's Run (or their edited plan) as the `show_plan` result, so the next turn carries the plan out. */
export function resumeWithPlan(state: AgentLoopState, decision: string): AgentLoopState {
  if (!state.plan) return state;
  const { toolUseId, results } = state.plan;
  return {
    ...state,
    plan: null,
    messages: [...state.messages, { role: 'user', content: [...results, { type: 'tool_result', tool_use_id: toolUseId, content: decision }] }],
  };
}

/**
 * Adds what the person's browser did as the results of the turn's screen calls, so the next turn
 * reads the screen as it now stands. `results` must answer the batch the run waits on; a step the
 * browser did not report counts as not done.
 */
export function resumeWithScreen(state: AgentLoopState, batchId: string, results: readonly { toolUseId: string; content: string; isError?: boolean }[]): AgentLoopState {
  if (!state.screen || state.screen.batchId !== batchId) return state;
  const byId = new Map(results.map((r) => [r.toolUseId, r]));
  const blocks = state.screen.steps.map(({ toolUseId }): AgentToolResultBlock => {
    const r = byId.get(toolUseId);
    if (!r) return { type: 'tool_result', tool_use_id: toolUseId, is_error: true, content: 'Not done: the browser did not report this step.' };
    return { type: 'tool_result', tool_use_id: toolUseId, content: clip(r.content), ...(r.isError ? { is_error: true } : {}) };
  });
  return { ...state, screen: null, messages: [...state.messages, { role: 'user', content: [...state.screen.results, ...blocks] }] };
}

/** One earlier chat turn, already masked, that a fresh loop is seeded with. */
export interface PriorTurn {
  sender: 'user' | 'assistant';
  text: string;
}

/**
 * A fresh loop for one request. Earlier turns of the chat (oldest first) go before the request, so
 * the model can read "for all" or "that client" against what was said. The Messages API wants the
 * first message from the user and the roles to alternate, so leading assistant turns are dropped and
 * neighbouring turns from the same sender are joined.
 */
export function newLoopState(request: string, prior: readonly PriorTurn[] = []): AgentLoopState {
  const messages: { role: 'user' | 'assistant'; content: string }[] = [];
  const push = (role: 'user' | 'assistant', text: string) => {
    const last = messages.at(-1);
    if (last?.role === role) last.content = `${last.content}\n\n${text}`;
    else if (messages.length > 0 || role === 'user') messages.push({ role, content: text });
  };
  for (const turn of prior) if (turn.text.trim()) push(turn.sender, turn.text.trim());
  push('user', request);
  return { messages, turns: 0, pending: null };
}
