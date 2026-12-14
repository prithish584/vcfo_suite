import { inngest } from './client';
import { askBudgets } from '@/lib/ask/config';
import { agentDecided, agentSegment, agentTimedOut, failAgentRun, isUuid } from '@/lib/ask/agent/run';
import { ASK_AGENT_CANCELLED_EVENT, ASK_AGENT_DECIDED_EVENT, ASK_AGENT_PLAN_DECIDED_EVENT, ASK_AGENT_RUN_EVENT, ASK_AGENT_SCREEN_DONE_EVENT } from '@/lib/ask/agent/types';

/**
 * The Ask VCFO agent run (MASTER-PLAN layer 4): the loop runs in steps, and every change it prepares
 * pauses the run with `step.waitForEvent` until the person decides the card. The decide route sends
 * `ask/agent.decided` with the run and card ids; the job reads what happened from the card itself.
 * No decision within ASK_AGENT_APPROVAL_HOURS cancels the run, and the card expires at the same time.
 * The run survives a closed panel and a redeploy: its state is the `ask_runs` row.
 * A person's Cancel (`cancelAgentRunByPerson`) marks the row cancelled and sends `ask/agent.cancelled`;
 * `cancelOn` then stops this function at its next step, including while it waits for a card.
 * A plan with writes ends this function with status `plan`; the plan route writes the person's Run
 * into the row and sends `ask/agent.plan-decided`, which starts the function again on the same run.
 * Steps on the person's screen (the in-app navigator) end this function with status `screen`; the
 * screen route writes what the browser did into the row and sends `ask/agent.screen-done`.
 */

/** Stops the Inngest run when its person cancels it (matched on the run id). */
export const ASK_RUN_CANCEL_ON = [{ event: ASK_AGENT_CANCELLED_EVENT, match: 'data.runId' }] as const;

/** The steps a handler needs, so a test can drive it with a fake. */
export interface AskRunStep {
  run<T>(id: string, fn: () => Promise<T>): Promise<T>;
  waitForEvent(id: string, opts: { event: string; timeout: string; if: string }): Promise<{ data: Record<string, unknown> } | null>;
}

export async function askRunHandler({ event, step }: { event: { data: Record<string, unknown> }; step: AskRunStep }) {
  const runId = event.data?.runId;
  if (!isUuid(runId)) return { skipped: 'invalid_payload' };
  const budgets = askBudgets();
  // One turn may prepare more than one card (a write per client), and the run waits on each in turn,
  // so the pauses are capped at twice the turn cap; the turn cap still bounds the model calls.
  for (let pause = 0; pause <= budgets.runMaxTurns * 2; pause += 1) {
    const segment = await step.run(`turns-${pause}`, () => agentSegment(runId));
    if (segment.kind !== 'approval') return { runId, status: segment.kind };
    const changesetId = segment.changesetId;
    if (!isUuid(changesetId)) return { runId, status: 'failed' };
    const decided = await step.waitForEvent(`approval-${pause}`, {
      event: ASK_AGENT_DECIDED_EVENT,
      timeout: `${budgets.agentApprovalHours}h`,
      // Both ids are checked as UUIDs above, so the expression holds nothing a person typed.
      if: `async.data.runId == '${runId}' && async.data.changesetId == '${changesetId}'`,
    });
    if (!decided) {
      await step.run(`timeout-${pause}`, () => agentTimedOut(runId));
      return { runId, status: 'cancelled' };
    }
    await step.run(`decided-${pause}`, () => agentDecided(runId, changesetId));
  }
  await step.run('too-many-pauses', () => failAgentRun(runId, 'too many pauses'));
  return { runId, status: 'failed' };
}

export const askRun = inngest.createFunction(
  {
    id: 'ask-run',
    retries: 1,
    concurrency: { limit: 2, key: 'event.data.profileId' },
    cancelOn: [...ASK_RUN_CANCEL_ON],
    onFailure: async ({ event, error }) => {
      const runId = (event.data.event.data as { runId?: unknown })?.runId;
      if (isUuid(runId)) await failAgentRun(runId, error);
    },
  },
  [{ event: ASK_AGENT_RUN_EVENT }, { event: ASK_AGENT_PLAN_DECIDED_EVENT }, { event: ASK_AGENT_SCREEN_DONE_EVENT }],
  async ({ event, step }) => askRunHandler({ event: event as { data: Record<string, unknown> }, step: step as unknown as AskRunStep }),
);
