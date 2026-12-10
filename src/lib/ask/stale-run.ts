import 'server-only';

import { failAgentRun } from '@/lib/ask/agent/run';
import { failAskDrop } from '@/lib/ask/drop/run';
import { DROP_WORKFLOW } from '@/lib/ask/drop/types';

/**
 * A run that has written no progress for this long has stopped: the web server restarted under an
 * inline read, or a job died. Without this it stayed "running" for good and the chat waited for ever.
 */
export const STALE_RUN_MINUTES = 30;

export const STALE_RUN_LINE =
  'This work stopped before it finished (the server restarted or took too long). Nothing was saved. Ask me again and I will start with the most useful files.';

type RunLike = { id: string; kind: string; workflow: string | null; status: string; updatedAt: Date };

/** Still marked as working, but silent for longer than STALE_RUN_MINUTES. */
export function isStaleRun(run: RunLike, now: Date): boolean {
  if (run.status !== 'queued' && run.status !== 'running') return false;
  return now.getTime() - run.updatedAt.getTime() > STALE_RUN_MINUTES * 60_000;
}

/** Marks a stale run failed with a clear chat line. Returns true when it did. */
export async function reapIfStale(run: RunLike, now: Date): Promise<boolean> {
  if (!isStaleRun(run, now)) return false;
  console.warn('[ask-vcfo] stale run marked failed', run.id, run.kind, run.workflow);
  const error = new Error('stale: no progress for 30 minutes');
  if (run.workflow === DROP_WORKFLOW) await failAskDrop(run.id, error, STALE_RUN_LINE);
  else if (run.kind === 'agent') await failAgentRun(run.id, error, STALE_RUN_LINE);
  else return false;
  return true;
}
