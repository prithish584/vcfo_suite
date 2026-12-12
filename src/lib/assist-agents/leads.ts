import type { AgentRunBucket } from '@/lib/card-agents/overview';
import { ASSIST_AGENTS, ASSIST_LEAD_IDS, leadOf, type AssistAgentId, type AssistSubAgent } from './catalog';

/**
 * THE LEADS (owner plan, 5 Dec 2026): VCFO on top, eight leads below it (one per domain, one
 * avatar each) and the workers (one per form, the catalog tasks) under each lead. Pure and
 * client-safe: the Agents page and the sidebar's Agents group read the same counts from here.
 */

export interface LeadCounts {
  /** Runs waiting on a person. */
  yourTurn: number;
  /** Runs the agent is working on. */
  running: number;
}

export interface AgentCounts {
  total: LeadCounts;
  /** Ask VCFO chat runs (not a catalog task). */
  vcfo: LeadCounts;
  byLead: Record<AssistAgentId, LeadCounts>;
  byTask: Record<string, LeadCounts>;
}

const zero = (): LeadCounts => ({ yourTurn: 0, running: 0 });

export function leadTitle(id: AssistAgentId): string {
  return ASSIST_AGENTS.find((a) => a.id === id)?.title ?? id;
}

/** The workers under a lead, in tree order. */
export function leadWorkers(id: AssistAgentId): AssistSubAgent[] {
  return ASSIST_AGENTS.find((a) => a.id === id)?.subAgents ?? [];
}

/** Open runs counted per lead and per worker. A run whose task the catalog does not know counts under VCFO. */
export function countAgentRuns(runs: ReadonlyArray<{ taskId: string; bucket: AgentRunBucket }>): AgentCounts {
  const byLead = Object.fromEntries(ASSIST_LEAD_IDS.map((id) => [id, zero()])) as Record<AssistAgentId, LeadCounts>;
  const byTask: Record<string, LeadCounts> = {};
  const total = zero();
  const vcfo = zero();
  for (const run of runs) {
    const key = run.bucket === 'your_turn' ? 'yourTurn' : run.bucket === 'running' ? 'running' : null;
    if (!key) continue;
    total[key] += 1;
    const lead = leadOf(null, run.taskId);
    if (!lead) {
      vcfo[key] += 1;
      continue;
    }
    byLead[lead][key] += 1;
    (byTask[run.taskId] ??= zero())[key] += 1;
  }
  return { total, vcfo, byLead, byTask };
}

/** One line for a lead: "3 running · 1 waiting on you", or "Idle". */
export function leadLine(c: LeadCounts): string {
  const parts = [c.running ? `${c.running} running` : null, c.yourTurn ? `${c.yourTurn} waiting on you` : null].filter(Boolean);
  return parts.length ? parts.join(' · ') : 'Idle';
}

/** What a worker's dot shows: its live state first, then whether it is built. */
export type WorkerState = 'your_turn' | 'running' | 'off' | 'built' | 'later';

export const WORKER_STATE_LABEL: Record<WorkerState, string> = {
  your_turn: 'Waiting on you',
  running: 'Running',
  off: 'Off',
  built: 'Built',
  later: 'Later',
};

export function workerState(task: Pick<AssistSubAgent, 'id' | 'status'>, counts: AgentCounts | null, off: boolean): WorkerState {
  const c = counts?.byTask[task.id];
  if (c?.yourTurn) return 'your_turn';
  if (c?.running) return 'running';
  if (off) return 'off';
  return task.status === 'later' ? 'later' : 'built';
}
