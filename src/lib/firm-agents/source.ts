import type { FirmAgentSubject } from './config';

/**
 * WHICH GST AGENTS RUN (Dec 2026, owner on a call: "use them directly"). The GST agents that are
 * already built and instructed on the CEO's enterprise Claude console (Firm OS, Plan A) can take
 * over from the agents built into VCFO Suite (the VCFO Assist recipes and the GSTZen return runs).
 *
 *   GST_AGENTS_SOURCE=console   a GST task started from the chat (agents.start) goes to the console
 *                               agent first; when the console cannot take it, the built-in agent runs
 *                               as before and the reply says why.
 *   GST_AGENTS_SOURCE=builtin   (default, also when unset) nothing changes.
 *
 * Pure: no SDK, no db.
 */

export type GstAgentSource = 'console' | 'builtin';

type Env = Record<string, string | undefined>;

export function readGstAgentSource(env: Env = process.env): GstAgentSource {
  return env.GST_AGENTS_SOURCE?.trim().toLowerCase() === 'console' ? 'console' : 'builtin';
}

/**
 * The catalog task (`src/lib/assist-agents/catalog.ts`) and the Run on portal subject of the
 * console agent that does the same work. A task not listed has no console agent yet.
 */
export type ConsoleTarget = { kind: 'registration'; stepId: string } | { kind: 'obligation'; obligationId: string };

export const CONSOLE_TARGET_OF_TASK: Record<string, ConsoleTarget> = {
  'gst-reg-01': { kind: 'registration', stepId: 'reg-4' },
  lut: { kind: 'registration', stepId: 'reg-5' },
  'gstr-1': { kind: 'obligation', obligationId: 'gst-gstr-1' },
  'gstr-3b': { kind: 'obligation', obligationId: 'gst-gstr-3b' },
  'gstr-9': { kind: 'obligation', obligationId: 'gst-gstr-9' },
  'gstr-9c': { kind: 'obligation', obligationId: 'gst-gstr-9c' },
};

export function consoleTargetOf(taskId: string): ConsoleTarget | null {
  return Object.prototype.hasOwnProperty.call(CONSOLE_TARGET_OF_TASK, taskId) ? CONSOLE_TARGET_OF_TASK[taskId] : null;
}

/** The subject for `startFirmAgentRun`. An obligation needs its filing (instance) row. */
export function subjectOf(target: ConsoleTarget, instanceId: string | null): FirmAgentSubject | null {
  if (target.kind === 'registration') return { kind: 'registration', stepId: target.stepId };
  return instanceId ? { kind: 'obligation', obligationId: target.obligationId, instanceId } : null;
}

/**
 * The console failures after which the built-in agent may run instead: the console is not set up,
 * refused the key, has no such agent or place, or did not answer. A refusal that must hold (the
 * kill switch, no access to the client, a missing client) never falls back.
 */
const FALLBACK_ERRORS = new Set(['not_configured', 'off', 'unauthorized', 'no_agent', 'no_environment', 'unreachable', 'no_agent_for_subject', 'no_filing']);

export function mayFallBack(error: string): boolean {
  return FALLBACK_ERRORS.has(error);
}

const WHY: Record<string, string> = {
  not_configured: 'its API key is not set in VCFO Suite',
  off: 'it is switched off in this app',
  unauthorized: 'it refused the API key',
  no_agent: 'it has no agent with that name',
  no_environment: 'it lists no environment for the agents',
  unreachable: 'it could not be reached',
  no_agent_for_subject: 'it has no agent for this work yet',
  no_filing: 'this period has no filing on the compliance calendar',
};

/** The line added to the reply when the built-in agent ran instead. */
export function fallbackNote(error: string): string {
  return `The console GST agent could not take this, because ${WHY[error] ?? 'it failed'}, so the built-in agent ran instead.`;
}
