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
    // A long folder read outlives a server restart or a slow moment, so one failed check is retried
    // (about 30 seconds in all) before the panel gives up. A run that is gone or not the caller's is final.
    retry: shouldRetryRun,
    retryDelay: (attempt) => Math.min(2_000 * 2 ** attempt, 10_000),
    staleTime: (query) => (active(query.state.data) ? 0 : Infinity),
    refetchInterval: (query) => (query.state.error ? false : !query.state.data || active(query.state.data) ? POLL_MS : false),
    refetchIntervalInBackground: true,
  });
}
