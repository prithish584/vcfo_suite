import type { AnswerEnvelope } from '@/data/ask/schema';
import type { LlmMessage, LlmTool } from '@/lib/ask/provider';
import type { ScreenBatchStep, ScreenStep } from '@/lib/navigator/types';
import type { FetchTrail } from '@/lib/ask/fetch-trail';
import type { AgentCrew } from './crew';

/**
 * The shapes of the Ask VCFO agent loop (MASTER-PLAN layers 3 and 4). A run is an `ask_runs` row with
 * `kind: 'agent'`; everything the loop needs to resume after a pause lives in that row's `state`
 * column as an `AgentRunState`. This file holds types and constants only, so the job, the routes
 * and the tests can import it.
 */

export const AGENT_WORKFLOW = 'agent';

/** Starts one run. Its data is `{ runId, profileId }`. */
export const ASK_AGENT_RUN_EVENT = 'ask/agent.run';

/** A person decided a card the run prepared. Its data is `{ runId, changesetId }`; the job reads the outcome itself. */
export const ASK_AGENT_DECIDED_EVENT = 'ask/agent.decided';

/**
 * A person pressed Run (or sent an edited plan) on the run's plan card. Its data is
 * `{ runId, profileId }`. The plan route has already written the decision into the run row and set
 * it running, so this event simply starts the ask-run job again, which carries on from the row.
 */
export const ASK_AGENT_PLAN_DECIDED_EVENT = 'ask/agent.plan-decided';

/** A person cancelled the run (Phase 4 controls). Its data is `{ runId }`; the job's `cancelOn` stops the Inngest run. */
export const ASK_AGENT_CANCELLED_EVENT = 'ask/agent.cancelled';

/**
 * The person's browser finished a batch of screen steps (the in-app navigator,
 * docs/context/notes/ask-navigator.md). Its data is `{ runId, profileId }`. The screen route has
 * already written the results into the run row, so this event starts the ask-run job again.
 */
export const ASK_AGENT_SCREEN_DONE_EVENT = 'ask/agent.screen-done';

/** One tool result block, as the Messages API takes it. */
export interface AgentToolResultBlock {
  type: 'tool_result';
  tool_use_id: string;
  content: string;
  is_error?: boolean;
}

/**
 * What a tool hands back to the loop. `approval` pauses the run until a person decides the card;
 * `screen` is a step for the person's browser, which pauses the run until the browser reports back.
 */
export interface AgentToolOutput {
  content: string;
  isError?: boolean;
  approval?: { changesetId: string; line: string };
  screen?: ScreenStep;
}

/** `screen` tools work the app on the person's own screen (the in-app navigator). */
export type AgentToolKind = 'read' | 'action' | 'memory' | 'screen';

export interface AgentTool {
  kind: AgentToolKind;
  definition: LlmTool;
  /** The registry name for an action tool (`tasks.create`); the tool name otherwise. */
  source: string;
  /** `call.turn` is the model turn that asked for this call, so the action tools can batch a turn's writes onto one card. */
  run(input: Record<string, unknown>, call?: { turn: number }): Promise<AgentToolOutput>;
}

/** One step of a plan the agent shows before it changes anything. */
export interface AgentPlanStep {
  text: string;
  /** `write` when the step prepares a change (a card); `read` when it only looks something up. */
  kind: 'read' | 'write';
}

/** The plan the `show_plan` tool carries: a goal line and its numbered steps. */
export interface AgentPlan {
  goal: string;
  steps: AgentPlanStep[];
}

/** The loop's own memory between invocations. Plain JSON, so it survives an Inngest step and a redeploy. */
export interface AgentLoopState {
  messages: LlmMessage[];
  /** Model turns taken so far, across every invocation of the run. */
  turns: number;
  /**
   * Set while the run waits for a person: the tool call that made the card and the other results of
   * that turn. `also` lists further calls of the turn that added rows to the same card, and `next`
   * the turn's other cards, which the run waits on one after another (`resumeWithDecision`).
   */
  pending: {
    toolUseId: string;
    changesetId: string;
    results: AgentToolResultBlock[];
    line?: string;
    also?: string[];
    next?: Array<{ changesetId: string; toolUseIds: string[]; line: string }>;
  } | null;
  /**
   * Set while the run waits for the person to Run, Edit or Cancel a plan with writes: the
   * `show_plan` call, the plan it showed and the other results of that turn. Absent on older rows.
   */
  plan?: { toolUseId: string; plan: AgentPlan; results: AgentToolResultBlock[] } | null;
  /** Which agent of the crew holds the work and the hand-offs so far, for the live panel. Absent on older rows. */
  crew?: AgentCrew;
  /** The fetch diagram: each source the run read, what came back and where. Absent on older rows. */
  fetches?: FetchTrail;
  /**
   * Set while the run waits for the person's browser to carry out a turn's screen steps: the batch
   * the browser reads from the run poll, and the other results of that turn. Absent on older rows.
   */
  screen?: { batchId: string; steps: ScreenBatchStep[]; results: AgentToolResultBlock[] } | null;
}

/** The run row's `state`. The progress, files, groups and unplaced keys are what the chat panel's poll reads. */
export interface AgentRunState {
  progress: { done: number; total: number; label: string };
  files: never[];
  groups: never[];
  unplaced: never[];
  instruction: string;
  answerMessageId?: string;
  /** The catalog task the run works as (its specialist, `src/lib/ask/memory/specialist.ts`). Its playbook is in the prompt. */
  specialist?: string;
  agent: AgentLoopState;
}

/**
 * How the loop closes: the model calls `definition` (render_answer) once, last, and `check` hydrates
 * and validates what it sent against the run's own tool results. A rejected answer goes back to the
 * model once with the reasons, as on the answer path.
 */
export interface AgentAnswerTool {
  definition: LlmTool;
  check(raw: unknown, messages: readonly LlmMessage[]): { ok: true; answer: AnswerEnvelope } | { ok: false; errors: string[] };
}

export type AgentOutcome =
  /** `answer` is set when the model closed with `render_answer` and the answer passed its checks. */
  | { kind: 'done'; text: string; answer?: AnswerEnvelope }
  | { kind: 'approval'; changesetId: string; line: string }
  /** The model showed a plan with writes; the run waits for the person to Run, Edit or Cancel it. */
  | { kind: 'plan'; plan: AgentPlan }
  | { kind: 'max_turns' }
  | { kind: 'over_budget' }
  | { kind: 'failed'; error: string }
  /** The inline agent stopped so the ask-run job carries the run on (a write is next, or the time is up). */
  | { kind: 'handover' }
  /** The turn asked for steps on the person's screen; the run waits for their browser to carry them out. */
  | { kind: 'screen'; batchId: string };

/** What one invocation of the run tells the job. */
export type AgentSegmentResult =
  | { kind: 'approval'; changesetId: string }
  | { kind: 'done' | 'max_turns' | 'over_budget' | 'failed' | 'skipped' | 'handover' | 'plan' | 'screen' };
