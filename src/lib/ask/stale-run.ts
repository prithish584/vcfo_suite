import 'server-only';

import { failAgentRun } from '@/lib/ask/agent/run';
import { recoverStaleDrop } from '@/lib/ask/drop/run';
import { DROP_WORKFLOW } from '@/lib/ask/drop/types';
import { INLINE_HEARTBEAT_MS } from '@/lib/ask/inline-queue';

/**
 * A run that has written no progress for this long has stopped: a job died, or an agent run inside
 * the web server lost its process. Without this it stayed "running" for good and the chat waited
 * for ever. An Inngest step can work this long on one file with no write, so the clock is long.
 */
export const STALE_RUN_MINUTES = 30;

/**
 * A drop inside the web server beats every 30 seconds (`INLINE_HEARTBEAT_MS`), whatever it is doing,
 * so four missed beats (two minutes) mean the server restarted. Two minutes is also the longest
 * single wait in a fetch (`GRAPH_DOWNLOAD_TIMEOUT_MS`). Before this the chat showed the last progress
 * for 30 minutes after a restart.
 */
export const STALE_INLINE_MS = 4 * INLINE_HEARTBEAT_MS;

export const STALE_RUN_LINE =
  'This work stopped before it finished (the server restarted or took too long). Nothing was saved. Ask me again and I will start with the most useful files.';

type RunLike = { id: string; kind: string; workflow: string | null; status: string; updatedAt: Date; state?: unknown };

/** True for a run whose heartbeat marked it as working inside the web server. */
export function isInlineRun(run: Pick<RunLike, 'state'>): boolean {
  return Boolean(run.state && typeof run.state === 'object' && (run.state as { inline?: unknown }).inline === true);
}

/** How long this run may be silent before it counts as stopped. */
export function staleAfterMs(run: Pick<RunLike, 'state'>): number {
  return isInlineRun(run) ? STALE_INLINE_MS : STALE_RUN_MINUTES * 60_000;
}

/** Still marked as working, but silent for longer than its clock allows. */
export function isStaleRun(run: RunLike, now: Date): boolean {
  if (run.status !== 'queued' && run.status !== 'running') return false;
  return now.getTime() - run.updatedAt.getTime() > staleAfterMs(run);
}

/**
 * Deals with a stopped run, once. A drop carries on from its next file or puts what it read on a
 * card (`recoverStaleDrop`); an agent run is marked failed with a clear chat line. Returns true when
 * this call changed the run, so the caller reads it again.
 */
export async function reapIfStale(run: RunLike, now: Date): Promise<boolean> {
  if (!isStaleRun(run, now)) return false;
  if (run.workflow === DROP_WORKFLOW) return recoverStaleDrop(run.id, new Date(now.getTime() - staleAfterMs(run)));
  if (run.kind !== 'agent') return false;
  console.warn('[ask-vcfo] stale run marked failed', run.id, run.kind, run.workflow);
  await failAgentRun(run.id, new Error(`stale: no progress for ${STALE_RUN_MINUTES} minutes`), STALE_RUN_LINE);
  return true;
}
