'use client';

import { useQuery } from '@tanstack/react-query';
import { DROP_ACTIVE_STATUSES, type DropRunView, type DropStatus } from '@/lib/ask/drop/types';
import { fetchAskRun } from './ask-api';

const POLL_MS = 2_000;

const RUN_RETRIES = 4;

/** Not found, signed out or not allowed: retrying cannot help. */
export function isFinalRunError(error: unknown): boolean {
  const status = (error as { status?: number } | null)?.status;
  return status === 401 || status === 403 || status === 404;
}

/** Retry a failed progress check a few times, unless the failure is final. */
export function shouldRetryRun(failures: number, error: unknown): boolean {
  return failures < RUN_RETRIES && !isFinalRunError(error);
}

export const askRunKey = (runId: string | null) => ['ask', 'run', runId] as const;

/** While the server does not answer (a restart takes a few minutes), the panel checks this often. */
export const OUTAGE_POLL_MS = 10_000;

/** After this long with no answer the panel stops and says it lost contact. */
export const LOST_CONTACT_MS = 15 * 60_000;

/**
 * True once the panel should give up on a run: the run is gone or not the caller's, or the server
 * has not answered for `LOST_CONTACT_MS` since the last good answer. Before that, a failed check
 * (a 502 while the server restarts) keeps polling, so the panel sees the drop carry on or put
 * what it found on a card as soon as the server is back. Both times come from the query's own state.
 */
export function runLostContact(state: { error: unknown; errorUpdatedAt: number; dataUpdatedAt: number }): boolean {
  if (!state.error) return false;
  return isFinalRunError(state.error) || state.errorUpdatedAt - state.dataUpdatedAt > LOST_CONTACT_MS;
}

/** True while the background job is still working on the run, so the panel keeps polling. */
export function isRunActive(run: Pick<DropRunView, 'status'> | null | undefined): boolean {
  return Boolean(run && DROP_ACTIVE_STATUSES.includes(run.status as DropStatus));
}

/**
 * A drop's progress from GET /api/ask/runs/:id. It polls every two seconds while the run is queued
 * or running and stops once the run waits for the person, finishes or fails. A finished run is not
 * fetched again, so a past answer that shows its cards costs one request.
 *
 * `active` widens what counts as still working: the panel passes one that also keeps polling an agent
 * run that waits on a card the person has just decided, until the run picks the decision up.
 */
export function useAskRun(runId: string | null, active: (run: DropRunView | undefined) => boolean = isRunActive) {
  return useQuery({
    queryKey: askRunKey(runId),
    queryFn: () => fetchAskRun(runId!),
    enabled: Boolean(runId),
    // A long folder read outlives a server restart or a slow moment, so a failed check is retried
    // (about 30 seconds in all), and then checked again every 10 seconds until `runLostContact`.
    // A run that is gone or not the caller's is final.
    retry: shouldRetryRun,
    retryDelay: (attempt) => Math.min(2_000 * 2 ** attempt, 10_000),
    staleTime: (query) => (active(query.state.data) ? 0 : Infinity),
    refetchInterval: (query) => {
      if (query.state.error) return runLostContact(query.state) ? false : OUTAGE_POLL_MS;
      return !query.state.data || active(query.state.data) ? POLL_MS : false;
    },
    refetchIntervalInBackground: true,
  });
}
