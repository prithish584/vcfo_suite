import type { AgentKind } from '@/lib/card-agents/agent-kinds';

/**
 * THE AGENT CREW (owner, 13 Dec 2026): Ask VCFO's work shown as a team of agents, live on screen.
 * VCFO is the lead (owner, 16 Dec 2026: "it should be in hierarchy"): it hands the work out to an
 * agent and gets it back, so every hand-off goes VCFO to an agent and back (hub and spoke). The
 * crew still costs no model call at all (owner: "do the thing which costs us less").
 * Who holds the work is worked out in code from the tool each turn calls:
 *
 *   - Intake reads the client: clients, people, documents, SharePoint, the questionnaire.
 *   - Applicability works out which laws apply: obligations, registrations, compliance heads.
 *   - Calendar turns them into dates: due dates, tasks, reminders, the calendar.
 *   - Drafter prepares changes for review: every other action tool (a card the person decides).
 *   - Reporter writes the answer: reports, briefs, status reads and the closing answer.
 *
 * Pure and client-safe: the loop records hand-offs into the run state, the run route passes them
 * to the panel, and the panel animates them.
 */

export const CREW: readonly AgentKind[] = ['vcfo', 'intake', 'applicability', 'calendar', 'drafter', 'reporter'];
export type CrewAgent = 'vcfo' | 'intake' | 'applicability' | 'calendar' | 'drafter' | 'reporter';

export interface CrewHandoff {
  from: CrewAgent;
  to: CrewAgent;
  /** What travels with the work, in a few words ("client details"). */
  label: string;
  /** The model turn it happened on. */
  turn: number;
  /** ISO time. */
  at: string;
}

export interface AgentCrew {
  /** The agent that holds the work now. */
  active: CrewAgent;
  handoffs: CrewHandoff[];
  /** True once the answer is back with VCFO. */
  done?: boolean;
}

/** The longest hand-off log kept in the run state; older ones drop off the front. */
export const CREW_LOG_MAX = 40;

/** What each agent hands on when it passes the work. */
export const HANDED: Record<CrewAgent, string> = {
  vcfo: 'the plan',
  intake: 'client details',
  applicability: 'laws that apply',
  calendar: 'due dates',
  drafter: 'drafts to review',
  reporter: 'the answer',
};

/** What each agent is doing while it holds the work, for the panel's line. */
export const DOING: Record<CrewAgent, string> = {
  vcfo: 'Planning the work',
  intake: 'Reading the client',
  applicability: 'Checking which laws apply',
  calendar: 'Working out the due dates',
  drafter: 'Drafting changes for your review',
  reporter: 'Writing the answer',
};

const RULES: ReadonlyArray<[CrewAgent, RegExp]> = [
  ['reporter', /report|brief|status|summar|(?:^|[^a-z])mis(?:[^a-z]|$)|profitab|dashboard|render_answer/i],
  ['calendar', /calendar|due|deadline|remind|schedule|task|my_day|today|week/i],
  ['applicability', /obligation|applicab|registration|compliance|filing|(?:^|[^a-z])(?:laws?|gst|tds|pf|esic?|roc)(?:[^a-z]|$)/i],
  ['intake', /client|engagement|people|person|contact|document|sharepoint|drop|folder|questionnaire|kyc|profile|director|company/i],
];

/** The crew agent that a tool call belongs to; memory tools stay with whoever holds the work (null). */
export function crewAgentForTool(tool: { kind: 'read' | 'action' | 'memory'; source: string; name?: string }): CrewAgent | null {
  if (tool.kind === 'memory') return null;
  const text = `${tool.source} ${tool.name ?? ''}`;
  if (tool.kind === 'action') {
    // A write is a draft for review, unless it plainly sets dates or tasks.
    return /calendar|due|deadline|remind|schedule|tasks?[._]/i.test(text) ? 'calendar' : 'drafter';
  }
  for (const [agent, pattern] of RULES) if (pattern.test(text)) return agent;
  return 'intake';
}

export function newCrew(): AgentCrew {
  return { active: 'vcfo', handoffs: [] };
}

/** The work moves to `to`: a hand-off from whoever holds it, or nothing when it is already there. */
export function handTo(crew: AgentCrew | undefined, to: CrewAgent | null, turn: number, now: Date): AgentCrew {
  const current = crew ?? newCrew();
  if (!to || to === current.active) return current;
  const at = now.toISOString();
  const step = (from: CrewAgent, next: CrewAgent): CrewHandoff => ({ from, to: next, label: HANDED[from], turn, at });
  // Hub and spoke (owner, 16 Dec 2026: VCFO is the lead and every hand-off goes through it): work
  // between two agents goes back to VCFO first, then out to the next agent.
  const moved = current.active !== 'vcfo' && to !== 'vcfo' ? [step(current.active, 'vcfo'), step('vcfo', to)] : [step(current.active, to)];
  // The work moved on, so it is no longer finished (a rejected answer goes back for another turn).
  return { active: to, handoffs: [...current.handoffs, ...moved].slice(-CREW_LOG_MAX) };
}

/** The answer is written: Reporter takes it if it does not hold it yet, then hands it back to VCFO. */
export function closeCrew(crew: AgentCrew | undefined, turn: number, now: Date): AgentCrew {
  const withReporter = handTo(crew, 'reporter', turn, now);
  return { ...handTo(withReporter, 'vcfo', turn, now), done: true };
}

/** One call of a model turn, as the crew reads it: a tool, the plan, or the closing answer. */
export type CrewCall = { kind: 'read' | 'action' | 'memory'; source: string; name: string } | { kind: 'plan' } | { kind: 'answer' };

/**
 * The crew after one model turn, from the calls it made in order: each tool hands the work to its
 * agent, the plan keeps it with VCFO, and the answer (or a turn with no calls) closes the chain.
 */
export function crewAfterTurn(crew: AgentCrew | undefined, calls: readonly CrewCall[], turn: number, now: Date): AgentCrew {
  let next = crew ?? newCrew();
  for (const call of calls) {
    if (call.kind === 'answer') return closeCrew(next, turn, now);
    next = handTo(next, call.kind === 'plan' ? 'vcfo' : crewAgentForTool(call), turn, now);
  }
  return next;
}

/** The crew is shown unless ASK_AGENT_CREW_VIEW is "off" (one switch, on for everyone). Pass `process.env` on the server. */
export function crewViewEnabled(env: Record<string, string | undefined>): boolean {
  return (env.ASK_AGENT_CREW_VIEW ?? '').trim().toLowerCase() !== 'off';
}

/** The crew of a run's state, or null when the run has none (a drop, an older run). */
export function crewOfState(state: unknown): AgentCrew | null {
  const crew = (state as { agent?: { crew?: AgentCrew } } | null)?.agent?.crew;
  if (!crew || !Array.isArray(crew.handoffs) || typeof crew.active !== 'string') return null;
  return crew;
}
