import type { BetaManagedAgentsSessionEvent } from '@anthropic-ai/sdk/resources/beta/sessions/events';

/**
 * Where one turn of a Firm OS agent session stands, read from the session's own events alone, so a
 * page reload or a server restart loses nothing. Ported from SBC Firm OS
 * (src/lib/claudeAgents/turn.ts there) so both apps read a session the same way. Pure.
 */

export type SessionEvent = BetaManagedAgentsSessionEvent;

export type TurnState = 'running' | 'completed' | 'needs_approval' | 'failed';

/** A tool call's input is shown shortened, so a big payload cannot swamp the card. */
export const MAX_INPUT_CHARS = 1_500;

export interface PendingCall {
  id: string;
  tool: string;
  /** The connector (MCP server) the call goes to, when it is not one of the agent's own tools. */
  connector: string | null;
  input: string;
  /** The sub-agent thread to answer on, when it did not come from the main one. */
  threadId: string | null;
}

export interface CustomCall {
  id: string;
  threadId: string | null;
}

export interface TurnView {
  state: TurnState;
  reply: string;
  toolsUsed: string[];
  pending: PendingCall[];
  unansweredCustom: CustomCall[];
  problem: string | null;
}

export const RUNNING_TURN: TurnView = { state: 'running', reply: '', toolsUsed: [], pending: [], unansweredCustom: [], problem: null };

const ERROR_WORDS: Readonly<Record<string, string>> = {
  billing_error: "Claude could not run this because of a billing limit on the firm's account.",
  mcp_authentication_failed_error: 'A connector the agent uses is not signed in. Check the credential vault on the Claude console.',
  mcp_connection_failed_error: 'A connector the agent uses could not be reached. The live browser may be down.',
  model_overloaded_error: "Claude's model is overloaded just now. Try again in a minute.",
  model_rate_limited_error: "Claude's model is rate limited just now. Try again in a minute.",
  model_request_failed_error: "Claude's model could not answer. Try again.",
  tool_use_limit_reached_error: 'The agent used more tools than it is allowed in one turn.',
  timeout_error: 'The agent took too long and was stopped.',
};
const GENERIC_PROBLEM = 'The agent stopped before it could finish. Try again.';

function threadOf(event: SessionEvent): string | null {
  return (event as { session_thread_id?: string | null }).session_thread_id ?? null;
}

export function shortInput(input: unknown): string {
  let json: string;
  try {
    json = JSON.stringify(input ?? {}) ?? '{}';
  } catch {
    json = '{}';
  }
  if (json.length <= MAX_INPUT_CHARS) return json;
  return `${json.slice(0, MAX_INPUT_CHARS)}\n… cut: ${json.length - MAX_INPUT_CHARS} more characters not shown`;
}

function messageText(event: SessionEvent): string {
  if (event.type !== 'agent.message') return '';
  return event.content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('');
}

function problemFor(events: readonly SessionEvent[]): string {
  const errors = events.flatMap((e) => (e.type === 'session.error' ? [String((e as { error?: { type?: unknown } }).error?.type ?? '')] : []));
  const last = errors[errors.length - 1];
  return (last ? ERROR_WORDS[last] : undefined) ?? GENERIC_PROBLEM;
}

function stateOf(events: readonly SessionEvent[], hasPending: boolean): { state: TurnState; problem: string | null } {
  const last = [...events].reverse().find((e) => e.type.startsWith('session.status_') && !e.type.includes('thread'));
  if (!last || last.type === 'session.status_running' || last.type === 'session.status_rescheduled') return { state: 'running', problem: null };
  if (last.type === 'session.status_terminated') return { state: 'failed', problem: problemFor(events) };
  if (last.type !== 'session.status_idle') return { state: 'running', problem: null };
  switch (last.stop_reason.type) {
    case 'end_turn':
      return { state: 'completed', problem: null };
    case 'requires_action':
      return { state: hasPending ? 'needs_approval' : 'running', problem: null };
    case 'refusal':
      return { state: 'failed', problem: 'Claude declined to do this one.' };
    case 'budget_reached':
      return { state: 'failed', problem: 'The session reached its spend limit on the Claude console.' };
    default:
      return { state: 'failed', problem: problemFor(events) };
  }
}

/**
 * Reads one turn from the events after the person's last message, oldest first. The agent's reply
 * is its own main-thread messages in order. A call waits for a yes or no only while Claude asked and
 * no answer has been sent. A session that says it needs action but has nothing left to answer is
 * still working, so it reads as running.
 */
export function deriveTurn(events: readonly SessionEvent[]): TurnView {
  const confirmed = new Set(events.flatMap((e) => (e.type === 'user.tool_confirmation' ? [e.tool_use_id] : [])));
  const answered = new Set(events.flatMap((e) => (e.type === 'user.custom_tool_result' ? [e.custom_tool_use_id] : [])));
  const reply = events
    .filter((e) => threadOf(e) === null)
    .map(messageText)
    .filter((part) => part !== '')
    .join('\n\n');
  const toolsUsed = events.flatMap((e) =>
    e.type === 'agent.tool_use' || e.type === 'agent.mcp_tool_use' || e.type === 'agent.custom_tool_use' ? [e.name] : [],
  );
  const pending: PendingCall[] = events.flatMap((e) => {
    if (e.type !== 'agent.tool_use' && e.type !== 'agent.mcp_tool_use') return [];
    if (e.evaluated_permission !== 'ask' || confirmed.has(e.id)) return [];
    const connector = e.type === 'agent.mcp_tool_use' ? e.mcp_server_name : null;
    return [{ id: e.id, tool: e.name, connector, input: shortInput(e.input), threadId: threadOf(e) }];
  });
  const unansweredCustom = events.flatMap((e) => (e.type === 'agent.custom_tool_use' && !answered.has(e.id) ? [{ id: e.id, threadId: threadOf(e) }] : []));
  return { ...stateOf(events, pending.length > 0), reply, toolsUsed: [...new Set(toolsUsed)], pending, unansweredCustom };
}
