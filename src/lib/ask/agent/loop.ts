import type { LlmProvider, LlmSystemBlock, LlmTool } from '@/lib/ask/provider';
import type { AgentAnswerTool, AgentLoopState, AgentOutcome, AgentTool, AgentToolResultBlock } from './types';

/**
 * The orchestrator: one model plans, calls tools and reacts to their results until it answers, a
 * change needs a person, or a cap is reached. It is pure apart from the provider and the tools it is
 * given, so the job can run it inside an Inngest step and the tests can run it with a mock model.
 *
 *   - Turns are capped by `maxTurns`, counted across every invocation of the run (the count is in the state).
 *   - Tokens are capped by the provider: the run context refuses a call past the run's budget with
 *     `RunOverBudget`, and the loop stops with `over_budget`.
 *   - A write never runs here. An action tool that needs approval prepares a card and returns
 *     `approval`; the loop stops with the other results of that turn kept, and `resumeWithDecision`
 *     adds the person's decision as the tool's result when the run wakes up.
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
  /** Called after each model turn, for the progress line. */
  onTurn?: (turns: number, label: string) => void | Promise<void>;
  /** The closing tool (render_answer). Without it the loop closes on the model's plain text. */
  answer?: AgentAnswerTool;
  /**
   * When to stop and hand the run to the background job (the inline agent sets this; the job does
   * not). `beforeWrite` stops on a turn that calls an action tool, before that tool runs, so the
   * job prepares the change. `deadline` (epoch ms, read with `now`) stops after a turn whose tools
   * have all run. Either way the state keeps every turn, so the job carries on from it.
   */
  handOver?: { beforeWrite?: boolean; deadline?: number; now?: () => number };
}

const ONE_AT_A_TIME =
  'Not prepared: one change waits for the person at a time. Propose it again after they decide the card that is already waiting.';

function clip(text: string): string {
  return text.length > TOOL_RESULT_MAX ? `${text.slice(0, TOOL_RESULT_MAX)}… (cut)` : text;
}

/** The tool list for the request, with the cache breakpoint on the last tool so the list is cached per role. */
export function toolDefinitions(tools: readonly AgentTool[], answer?: LlmTool): LlmTool[] {
  const all = [...tools.map((t) => t.definition), ...(answer ? [answer] : [])];
  return all.map((t, i) => (i === all.length - 1 ? { ...t, cache_control: { type: 'ephemeral' as const } } : t));
}

/** A label for the progress line from the tools a turn called. */
function turnLabel(tools: readonly AgentTool[], names: readonly string[]): string {
  if (names.length === 0) return 'Writing the answer…';
  const kinds = new Set(names.map((n) => tools.find((t) => t.definition.name === n)?.kind));
  if (kinds.has('action')) return 'Preparing a change…';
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
  if (state.pending) return { state, outcome: { kind: 'approval', changesetId: state.pending.changesetId, line: '' } };
  const byName = new Map(input.tools.map((t) => [t.definition.name, t]));
  const tools = toolDefinitions(input.tools, input.answer?.definition);
  const answerName = input.answer?.definition.name;
  const now = input.handOver?.now ?? Date.now;
  let retried = false;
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
      await input.onTurn?.(state.turns, turnLabel(input.tools, uses.map((u) => u.name).filter((n) => n !== answerName)));
      if (uses.length === 0) {
        const text = response.content
          .map((b) => (b.type === 'text' ? b.text : ''))
          .join('\n')
          .trim();
        return { state, outcome: { kind: 'done', text } };
      }
      if (input.handOver?.beforeWrite && uses.some((u) => byName.get(u.name)?.kind === 'action')) return { state, outcome: { kind: 'handover' } };
    }

    const results: AgentToolResultBlock[] = [];
    let approval: { toolUseId: string; changesetId: string; line: string } | null = null;
    for (const use of uses) {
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
      if (approval && tool.kind === 'action') {
        results.push({ type: 'tool_result', tool_use_id: use.id, is_error: true, content: ONE_AT_A_TIME });
        continue;
      }
      let output;
      try {
        output = await tool.run((use.input ?? {}) as Record<string, unknown>);
      } catch (error) {
        console.warn('[ask-agent] tool failed', use.name, error instanceof Error ? error.message : error);
        output = { content: 'The tool failed.', isError: true };
      }
      if (output.approval) {
        approval = { toolUseId: use.id, ...output.approval };
        continue;
      }
      results.push({ type: 'tool_result', tool_use_id: use.id, content: clip(output.content), ...(output.isError ? { is_error: true } : {}) });
    }
    if (approval) {
      state.pending = { toolUseId: approval.toolUseId, changesetId: approval.changesetId, results };
      return { state, outcome: { kind: 'approval', changesetId: approval.changesetId, line: approval.line } };
    }
    // All tool results of one turn go back in a single user message.
    state.messages.push({ role: 'user', content: results });
    if (input.handOver?.deadline !== undefined && now() >= input.handOver.deadline) return { state, outcome: { kind: 'handover' } };
  }
}

/** Adds the person's decision as the paused tool's result, so the next turn reads what happened to the card. */
export function resumeWithDecision(state: AgentLoopState, decision: string): AgentLoopState {
  if (!state.pending) return state;
  const { toolUseId, results } = state.pending;
  return {
    ...state,
    pending: null,
    messages: [...state.messages, { role: 'user', content: [...results, { type: 'tool_result', tool_use_id: toolUseId, content: decision }] }],
  };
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
