import 'server-only';

import type { AuthContext } from '@/auth/guards';
import { getOwnAskRun, updateAskRun } from '@/db/repositories/ask-runs';
import type { JsonValue } from '@/lib/ask/changeset/types';
import { maskIdentityNumbers } from '@/lib/ask/mask';
import { SCREEN_TEXT_MAX, type ScreenBatchReport, type ScreenBatchView, type ScreenStepResult } from '@/lib/navigator/types';
import { cancelAgentRunByPerson } from './cancel';
import { resumeWithScreen } from './loop';
import { queueAgentRun } from './run';
import { ASK_AGENT_SCREEN_DONE_EVENT, type AgentRunState } from './types';

/**
 * The person's browser reports a batch of screen steps (the in-app navigator,
 * docs/context/notes/ask-navigator.md). The run waits at `running` with the batch in its state
 * (`agent.screen`); the browser read it from the run poll and carried it out. Then:
 *
 *   - report: each step's result goes back to the model as the result of its call, the last one
 *     with the page as it now stands, and `ask/agent.screen-done` carries the run on;
 *   - stop: the person pressed Stop, so the run is cancelled as by the panel's Cancel.
 *
 * Only the run's owner reaches it: `getOwnAskRun` returns null for anyone else's run.
 * What the browser sends is page text, so identity numbers are masked and every part is cut short.
 */

export type ScreenDecision = { action: 'report'; report: ScreenBatchReport } | { action: 'stop' };

export type ScreenDecisionResult = 'running' | 'cancelled' | 'not_found' | 'not_waiting';

const NOTE_MAX = 500;

const STATUS_WORDS: Record<ScreenStepResult['status'], string> = {
  done: 'Done',
  failed: 'Not done',
  declined: 'Not done: the person pressed "Don\'t allow"',
  refused: 'Not done: this step stays with the person',
  skipped: 'Not tried, because an earlier step did not go through',
};

/** The batch the browser should carry out now, for the run poll. Null when the run waits on nothing. */
export function pendingScreen(run: { status: string; state: unknown }): ScreenBatchView | null {
  if (run.status !== 'running') return null;
  const screen = (run.state as Partial<AgentRunState> | null)?.agent?.screen;
  return screen ? { batchId: screen.batchId, steps: screen.steps } : null;
}

function clip(text: string, max: number): string {
  const masked = maskIdentityNumbers(String(text ?? ''));
  return masked.length > max ? `${masked.slice(0, max)}… (cut)` : masked;
}

export async function decideScreen(ctx: AuthContext, runId: string, decision: ScreenDecision): Promise<ScreenDecisionResult> {
  const run = await getOwnAskRun(ctx, runId);
  if (!run || run.kind !== 'agent') return 'not_found';
  if (decision.action === 'stop') return (await cancelAgentRunByPerson(ctx, runId)) === 'cancelled' ? 'cancelled' : 'not_waiting';
  const state = (run.state ?? {}) as unknown as Partial<AgentRunState>;
  const waiting = pendingScreen(run);
  if (!waiting || !state.agent || waiting.batchId !== decision.report.batchId) return 'not_waiting';

  const { report } = decision;
  const last = waiting.steps.at(-1)?.toolUseId;
  const results = report.results
    .filter((r) => waiting.steps.some((s) => s.toolUseId === r.toolUseId))
    .map((r) => {
      const isError = r.status !== 'done';
      let content = `${STATUS_WORDS[r.status] ?? 'Not done'}. ${clip(r.note, NOTE_MAX)}`;
      if (r.download) content += ` Download started: ${clip(r.download, 200)}.`;
      if (r.toolUseId === last) content += `\n\nThe screen now (${clip(report.url, 300)}):\n${clip(report.screen, SCREEN_TEXT_MAX)}`;
      return { toolUseId: r.toolUseId, content, ...(isError ? { isError } : {}) };
    });
  // The last step may not have been tried; the page as it stands still goes back with the last reported step.
  if (last && !results.some((r) => r.toolUseId === last) && results.length > 0) {
    const tail = results.at(-1)!;
    tail.content += `\n\nThe screen now (${clip(report.url, 300)}):\n${clip(report.screen, SCREEN_TEXT_MAX)}`;
  }

  const next: AgentRunState = {
    ...(state as AgentRunState),
    agent: resumeWithScreen(state.agent, waiting.batchId, results),
    progress: { ...(state.progress ?? { done: 0, total: 0, label: '' }), label: 'Reading your screen…' },
  };
  await updateAskRun(ctx, runId, { status: 'running', state: next as unknown as JsonValue });
  // A run that cannot be queued is marked failed there, and its line says so in the chat.
  await queueAgentRun(ctx, runId, ASK_AGENT_SCREEN_DONE_EVENT);
  return 'running';
}
