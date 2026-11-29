import type { AgentRunItem } from '@/lib/card-agents/overview';
import { agentNameOf, findSubAgent } from '@/lib/assist-agents/catalog';
import type { AssistAgentRunView } from '@/lib/assist-agents/types';
import { GST_FORM_LABEL, type GstReturnRunView } from '@/lib/gstzen/types';
import { LIVE_GATE_SHORT, type LiveSessionView } from '@/lib/live-browser/types';
import type { LiveGate } from '@/lib/live-browser/contract';
import { appEngagementId } from '@/lib/projects/legacy-engagement-ids';
import {
  AGENT_RUN_STATUS_LABEL,
  KIND_ROUTE,
  KIND_TABLE,
  agentRunId,
  allowedControls,
  toAgentRunStatus,
  type AgentRunKind,
  type AgentRunStatus,
  type AgentRunView,
} from './contract';

/**
 * ADAPTERS (Phase 4, A2): each run table's own view, as the one `AgentRunView`. Pure. The rows come
 * from the tables' own repositories (`src/lib/agent-runs/runs.ts` calls them with the person's
 * AuthContext), so the scope is always the table's own rule; nothing here reads the database.
 */

const ASK_AGENT_NAME = 'Ask VCFO';

function taskName(taskId: string): { agentName: string; form: string } {
  const task = findSubAgent(taskId);
  return task ? { agentName: agentNameOf(task), form: task.form } : { agentName: taskId, form: taskId };
}

function base(kind: AgentRunKind, rowId: string, rawStatus: string): Pick<AgentRunView, 'id' | 'kind' | 'table' | 'rowId' | 'route' | 'status' | 'rawStatus' | 'controls'> {
  const status: AgentRunStatus = toAgentRunStatus(kind, rawStatus);
  return { id: agentRunId(kind, rowId), kind, table: KIND_TABLE[kind], rowId, route: KIND_ROUTE[kind], status, rawStatus, controls: allowedControls(kind, status) };
}

const labelOf = (status: AgentRunStatus, gate: string | null, gateWord?: string): string =>
  status === 'waiting_person' && gate ? `Your turn: ${gateWord ?? gate.toLowerCase()}` : AGENT_RUN_STATUS_LABEL[status];

/** A control room item (`listAgentRunsOverview`) as a run view. The item already carries the scope's own label. */
export function fromAgentRunItem(item: AgentRunItem): AgentRunView {
  const kind = item.source;
  return {
    ...base(kind, item.rowId, item.rawStatus),
    label: item.stateLabel,
    taskId: kind === 'ask' ? null : item.taskId,
    agentName: item.agentName,
    engagementId: item.engagementId || null,
    companyName: item.engagementId ? item.companyName : null,
    gate: item.gate,
    progress: { done: item.fieldsDone, total: item.fieldsTotal, text: item.progressText },
    startedAt: item.startedAt,
    endedAt: item.endedAt,
    startedBy: item.startedBy,
    result: item.result,
    error: item.error,
    href: item.href,
  };
}

export function fromLiveSession(s: LiveSessionView, href: string | null = null): AgentRunView {
  const b = base('session', s.id, s.status);
  const gateWord = s.gate ? LIVE_GATE_SHORT[s.gate as LiveGate] : undefined;
  return {
    ...b,
    label: b.status === 'paused' ? 'Paused' : labelOf(b.status, s.gate, gateWord),
    taskId: s.taskId,
    agentName: taskName(s.taskId).agentName,
    engagementId: appEngagementId(s.engagementId),
    companyName: s.companyName,
    gate: s.gate,
    progress: { done: s.fieldsDone, total: s.fieldsTotal, text: s.progressText },
    startedAt: s.createdAt,
    endedAt: s.endedAt,
    startedBy: s.startedByName,
    result: null,
    error: s.status === 'failed' ? s.progressText : null,
    href,
  };
}

export function fromAssistRun(r: AssistAgentRunView, href: string | null = null): AgentRunView {
  const b = base('extension', r.id, r.status);
  const gate = r.status === 'waiting_user' && r.state.startsWith('WAIT_') ? r.state.slice(5) : null;
  return {
    ...b,
    label: labelOf(b.status, gate),
    taskId: r.subAgent,
    agentName: taskName(r.subAgent).agentName,
    engagementId: r.engagementId,
    companyName: r.companyName,
    gate,
    progress: { done: r.fieldsFilled, total: r.fieldsTotal, text: null },
    startedAt: r.startedAt,
    endedAt: r.finishedAt,
    startedBy: r.userName,
    result: r.srn ? `SRN ${r.srn}` : r.blanks.length ? `${r.blanks.length} left blank` : null,
    error: r.error,
    href,
  };
}

const GST_GATE: Record<string, { gate: string; word: string }> = {
  consent_needed: { gate: 'OTP', word: 'consent OTP' },
  saved: { gate: 'CHECKS', word: 'certifier checks' },
  checked: { gate: 'PAY', word: 'pay and EVC' },
};

export function fromGstRun(g: GstReturnRunView, opts: { companyName?: string | null; href?: string | null } = {}): AgentRunView {
  const b = base('gst', g.id, g.status);
  const taskId = g.form.replace(/^gstr/, 'gstr-');
  const turn = GST_GATE[g.status];
  return {
    ...b,
    label: g.status === 'saving' ? 'Saving return' : g.status === 'filing' ? 'Filing' : g.status === 'filed' ? 'Filed' : labelOf(b.status, turn?.gate ?? null, turn?.word),
    taskId,
    agentName: findSubAgent(taskId) ? taskName(taskId).agentName : `${GST_FORM_LABEL[g.form]} return`,
    engagementId: g.engagementId,
    companyName: opts.companyName ?? null,
    gate: turn?.gate ?? null,
    progress: { done: 0, total: 0, text: g.periodLabel },
    startedAt: g.createdAt,
    endedAt: g.filedAt ?? (b.status === 'done' || b.status === 'failed' || b.status === 'cancelled' ? g.updatedAt : null),
    startedBy: null,
    result: g.arn ? `ARN ${g.arn}` : g.status === 'saved' || g.status === 'checked' ? 'Draft saved' : null,
    error: g.error,
    href: opts.href ?? null,
  };
}

/** The fields of an `ask_runs` row the adapter reads (the row's state is stored masked). */
export interface AskRunLike {
  id: string;
  status: string;
  goal: string;
  turns: number;
  error: string | null;
  engagementId: string | null;
  state: unknown;
  createdAt: Date | string;
  finishedAt: Date | string | null;
  updatedAt: Date | string;
}

const iso = (d: Date | string | null): string | null => (d ? new Date(d).toISOString() : null);

export function fromAskRun(r: AskRunLike, opts: { companyName?: string | null; startedBy?: string | null } = {}): AgentRunView {
  const b = base('ask', r.id, r.status);
  const progress = ((r.state ?? {}) as { progress?: { done?: number; total?: number; label?: string } }).progress ?? {};
  const gate = r.status === 'waiting_approval' ? 'CARD' : null;
  return {
    ...b,
    label: gate ? 'Your turn: decide the card' : r.status === 'waiting_reply' ? 'Your turn: reply in the chat' : (progress.label ?? AGENT_RUN_STATUS_LABEL[b.status]),
    taskId: null,
    agentName: ASK_AGENT_NAME,
    engagementId: r.engagementId ? appEngagementId(r.engagementId) : null,
    companyName: opts.companyName ?? null,
    gate,
    progress: { done: typeof progress.done === 'number' ? progress.done : r.turns, total: typeof progress.total === 'number' ? progress.total : 0, text: r.goal.slice(0, 200) },
    startedAt: iso(r.createdAt)!,
    endedAt: iso(r.finishedAt),
    startedBy: opts.startedBy ?? null,
    result: null,
    error: r.error,
    href: null,
  };
}
