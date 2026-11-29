/**
 * ONE RUN CONTRACT (docs/specs/ask-vcfo/MEMORY-AND-AGENTS-PLAN.md, Phase 4 step 1). Four tables hold
 * agent runs, each with its own words for where a run is:
 *
 *   kind        table                    what it is
 *   session     live_browser_sessions    a live portal session on SBC's server browser
 *   extension   assist_agent_runs        a VCFO Assist run in a person's own browser extension
 *   gst         gst_return_runs          a GST return filed through the GSP API
 *   ask         ask_runs (kind = agent)  an Ask VCFO agent run started from the chat
 *
 * This file gives them one status set, one view and one id. Pure: no db, no env, no React, so the
 * views, the chat and the tests import it. The kinds use the same words as the control room's
 * sources (`src/lib/card-agents/overview.ts`), so `<kind>:<row id>` is the control room's item id too.
 */

export const AGENT_RUN_STATUSES = ['queued', 'running', 'waiting_person', 'paused', 'done', 'failed', 'cancelled'] as const;
export type AgentRunStatus = (typeof AGENT_RUN_STATUSES)[number];

export const AGENT_RUN_KINDS = ['session', 'extension', 'gst', 'ask'] as const;
export type AgentRunKind = (typeof AGENT_RUN_KINDS)[number];

export type AgentRunTable = 'live_browser_sessions' | 'assist_agent_runs' | 'gst_return_runs' | 'ask_runs';

export const KIND_TABLE: Record<AgentRunKind, AgentRunTable> = {
  session: 'live_browser_sessions',
  extension: 'assist_agent_runs',
  gst: 'gst_return_runs',
  ask: 'ask_runs',
};

/** Where a run works: on a portal through a browser, through a GSP API, or inside the chat. */
export type AgentRunRouteKind = 'browser' | 'api' | 'chat';

export const KIND_ROUTE: Record<AgentRunKind, AgentRunRouteKind> = { session: 'browser', extension: 'browser', gst: 'api', ask: 'chat' };

export const AGENT_RUN_CONTROLS = ['start', 'status', 'pause', 'resume', 'cancel'] as const;
export type AgentRunControl = (typeof AGENT_RUN_CONTROLS)[number];

export const AGENT_RUN_STATUS_LABEL: Record<AgentRunStatus, string> = {
  queued: 'Queued',
  running: 'Running',
  waiting_person: 'Your turn',
  paused: 'Paused',
  done: 'Done',
  failed: 'Failed',
  cancelled: 'Cancelled',
};

/* ------------------------------------------------------------- each table's status, mapped */

/** `live_browser_sessions.status` (`src/lib/live-browser/contract.ts`). `ready` means the portal is open and waits for the person to log in. */
export const LIVE_SESSION_STATUS: Record<string, AgentRunStatus> = {
  starting: 'queued',
  ready: 'waiting_person',
  your_turn: 'waiting_person',
  running: 'running',
  paused: 'paused',
  done: 'done',
  cancelled: 'cancelled',
  failed: 'failed',
  // Ended by a limit (idle, max time, the kill switch), not by an error.
  expired: 'cancelled',
};

/** `assist_agent_runs.status`. */
export const ASSIST_RUN_STATUS: Record<string, AgentRunStatus> = {
  running: 'running',
  waiting_user: 'waiting_person',
  done: 'done',
  failed: 'failed',
  cancelled: 'cancelled',
};

/**
 * `gst_return_runs.status` (`src/lib/gstzen/run-state.ts`). A draft has not started. Consent, the
 * certifier's checks, the payment and the EVC are all the person's turn: the agent never types an
 * OTP and never pays.
 */
export const GST_RETURN_STATUS: Record<string, AgentRunStatus> = {
  draft: 'queued',
  consent_needed: 'waiting_person',
  saving: 'running',
  saved: 'waiting_person',
  checked: 'waiting_person',
  filing: 'running',
  filed: 'done',
  failed: 'failed',
  cancelled: 'cancelled',
};

/** `ask_runs.status`, for every workflow that writes it (agent, drop, fill). */
export const ASK_RUN_STATUS: Record<string, AgentRunStatus> = {
  queued: 'queued',
  running: 'running',
  waiting_reply: 'waiting_person',
  waiting_approval: 'waiting_person',
  waiting_user: 'waiting_person',
  done: 'done',
  failed: 'failed',
  over_budget: 'failed',
  cancelled: 'cancelled',
  // A fill the person stopped.
  stopped: 'cancelled',
};

export const STATUS_BY_KIND: Record<AgentRunKind, Record<string, AgentRunStatus>> = {
  session: LIVE_SESSION_STATUS,
  extension: ASSIST_RUN_STATUS,
  gst: GST_RETURN_STATUS,
  ask: ASK_RUN_STATUS,
};

/** The contract status of a table's own status. Unknown reads as failed, so no control acts on a run nobody understands. */
export function toAgentRunStatus(kind: AgentRunKind, raw: string | null | undefined): AgentRunStatus {
  return (raw && Object.prototype.hasOwnProperty.call(STATUS_BY_KIND[kind], raw) ? STATUS_BY_KIND[kind][raw] : undefined) ?? 'failed';
}

const OPEN = new Set<AgentRunStatus>(['queued', 'running', 'waiting_person', 'paused']);

export function isOpenAgentRunStatus(status: AgentRunStatus): boolean {
  return OPEN.has(status);
}

/* -------------------------------------------------------------------------- controls */

/**
 * What each kind can do at all. A control a kind cannot do carries the reason the chat shows. Every
 * run stays attended (G12): a person still types the login, captcha and OTP and presses Submit.
 */
export const KIND_CONTROLS: Record<AgentRunKind, Record<AgentRunControl, true | string>> = {
  session: { start: true, status: true, pause: true, resume: true, cancel: true },
  extension: {
    start: 'This run works in your own browser through VCFO Assist. Start it from the card in the extension panel.',
    status: true,
    pause: 'This run works in your own browser through VCFO Assist. Pause it from the extension panel.',
    resume: 'This run works in your own browser through VCFO Assist. Carry on from the extension panel.',
    cancel: 'This run works in your own browser through VCFO Assist. Stop it from the extension panel.',
  },
  gst: {
    start: true,
    status: true,
    pause: 'A GST return moves one step at a time when a person presses the next step on its card. Nothing runs between steps, so there is nothing to pause.',
    resume: 'A GST return carries on when a person presses the next step on its card.',
    cancel: true,
  },
  ask: {
    start: true,
    status: true,
    pause: 'A chat run cannot be paused. It already waits for you at every card; cancel it to stop it.',
    resume: 'A chat run carries on by itself once you decide its card.',
    cancel: true,
  },
};

/** Why a control cannot act on a run in this status, or null when it can. */
export function controlBlockedReason(kind: AgentRunKind, status: AgentRunStatus, control: AgentRunControl): string | null {
  const can = KIND_CONTROLS[kind][control];
  if (can !== true) return can;
  if (control === 'start' || control === 'status') return null;
  if (!isOpenAgentRunStatus(status)) return `This run has already ended (${AGENT_RUN_STATUS_LABEL[status].toLowerCase()}).`;
  if (control === 'pause' && status === 'paused') return 'This run is already paused.';
  if (control === 'resume' && status !== 'paused') return 'This run is not paused.';
  return null;
}

/** The controls that make sense on one run now. `start` is not one of them: it makes a new run. */
export function allowedControls(kind: AgentRunKind, status: AgentRunStatus): AgentRunControl[] {
  return AGENT_RUN_CONTROLS.filter((c) => c !== 'start' && controlBlockedReason(kind, status, c) === null);
}

/* ------------------------------------------------------------------------------- ids */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isAgentRunKind(value: unknown): value is AgentRunKind {
  return typeof value === 'string' && (AGENT_RUN_KINDS as readonly string[]).includes(value);
}

export function agentRunId(kind: AgentRunKind, rowId: string): string {
  return `${kind}:${rowId}`;
}

/** `<kind>:<uuid>`, or null for anything else. */
export function parseAgentRunId(id: string): { kind: AgentRunKind; rowId: string } | null {
  const parts = id.split(':');
  if (parts.length !== 2) return null;
  const [kind, rowId] = parts as [string, string];
  return isAgentRunKind(kind) && UUID.test(rowId) ? { kind, rowId } : null;
}

/* ------------------------------------------------------------------------------- the view */

/** One run of any kind, as the chat, the control room and the controls read it. No value, no secret. */
export interface AgentRunView {
  /** `<kind>:<row id>`. */
  id: string;
  kind: AgentRunKind;
  table: AgentRunTable;
  rowId: string;
  route: AgentRunRouteKind;
  status: AgentRunStatus;
  /** The status as the run's own table holds it. */
  rawStatus: string;
  /** A short line, for example "Your turn: OTP" or "Saving return". */
  label: string;
  /** The catalog task (`spice-a`, `gstr-3b`), or null for a chat run. */
  taskId: string | null;
  agentName: string;
  /** The engagement id the app's URLs use, or null for a chat run on no client. */
  engagementId: string | null;
  companyName: string | null;
  /** The human gate the run waits at (`LOGIN`, `OTP`, `CHECKS`, `CARD`), or null. */
  gate: string | null;
  progress: { done: number; total: number; text: string | null };
  startedAt: string;
  endedAt: string | null;
  startedBy: string | null;
  /** "SRN AB1234", "ARN AA29…", "Draft saved". */
  result: string | null;
  error: string | null;
  href: string | null;
  /** The controls that make sense now, for this kind and this status (`allowedControls`). */
  controls: AgentRunControl[];
}
