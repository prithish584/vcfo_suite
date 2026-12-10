'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/projects/engagements-db';
import type { EvidenceRunView, EvidenceState, MarkRestResult } from '@/db/repositories/compliance-evidence';
import type { EvidenceFolderEntry, EvidenceRootFinding } from '@/lib/onboarding/evidence/sharepoint';
import { onboardingQueryKey } from '@/views/onboarding/use-project-onboarding';

/** What `GET /api/engagements/:id/evidence` answers. */
export type EvidencePayload = EvidenceState & { reconnectHref: string };

type RunPayload = { run: EvidenceRunView; via?: 'queued' | 'inline' };

const base = (engagementId: string) => `/api/engagements/${encodeURIComponent(engagementId)}/evidence`;

export const evidenceKey = (engagementId: string, runId: string | null) => ['onboarding-evidence', engagementId, runId ?? 'latest'] as const;

/** The page polls a run this often while it crawls or applies. */
const POLL_MS = 2500;

/** True while a run moves on its own: a crawl listing or reading files, or an apply. */
export function isMoving(run: Pick<EvidenceRunView, 'status' | 'phase'> | null | undefined): boolean {
  if (!run) return false;
  return run.status === 'publishing' || (run.status === 'preview' && (run.phase === 'listing' || run.phase === 'reading'));
}

/**
 * The project's evidence step and the writes it makes: find or pick the SharePoint folder, crawl,
 * resume, review (leave out, put back, approve), apply and mark the rest filed. A run that moves
 * on its own is polled until it stops.
 */
export function useEvidence(engagementId: string, runId: string | null) {
  const queryClient = useQueryClient();
  const key = evidenceKey(engagementId, runId);

  const state = useQuery({
    queryKey: key,
    queryFn: () =>
      apiFetch<EvidencePayload>(`${base(engagementId)}${runId ? `?runId=${encodeURIComponent(runId)}` : ''}`, { fallbackError: 'Could not load the evidence.' }),
    staleTime: 5_000,
    refetchInterval: (query) => (isMoving(query.state.data?.run) ? POLL_MS : false),
  });

  /** Reloads every evidence read of the project, and the onboarding, whose step may change. */
  const settle = () => {
    void queryClient.invalidateQueries({ queryKey: ['onboarding-evidence', engagementId] });
    void queryClient.invalidateQueries({ queryKey: onboardingQueryKey(engagementId) });
  };
  const putRun = (run: EvidenceRunView) => {
    queryClient.setQueryData<EvidencePayload>(key, (prev) => (prev ? { ...prev, run } : prev));
    settle();
  };

  const setRoot = useMutation({
    mutationFn: (body: { auto: true } | { itemId: string; path: string | null }) =>
      apiFetch<{ root: { driveId: string; itemId: string; path: string } }>(`${base(engagementId)}/root`, {
        method: 'POST',
        body: JSON.stringify(body),
        fallbackError: 'Could not keep the folder.',
      }),
    onSuccess: settle,
  });

  const crawl = useMutation({
    mutationFn: (resumeRunId?: string) =>
      apiFetch<RunPayload>(`${base(engagementId)}/crawl`, {
        method: 'POST',
        body: JSON.stringify(resumeRunId ? { runId: resumeRunId } : {}),
        fallbackError: resumeRunId ? 'Could not resume.' : 'Could not start the crawl.',
      }),
    onSuccess: (data) => putRun(data.run),
  });

  const review = useMutation({
    mutationFn: (body: { runId: string; exclude?: string[]; include?: string[]; approve?: boolean }) =>
      apiFetch<RunPayload>(`${base(engagementId)}/approve`, { method: 'POST', body: JSON.stringify(body), fallbackError: 'Could not save the review.' }),
    onSuccess: (data) => putRun(data.run),
  });

  const apply = useMutation({
    mutationFn: (body: { runId: string; resume?: boolean }) =>
      apiFetch<RunPayload>(`${base(engagementId)}/apply`, {
        method: 'POST',
        body: JSON.stringify(body),
        fallbackError: body.resume ? 'Could not resume the apply.' : 'Could not start the apply.',
      }),
    onSuccess: (data) => putRun(data.run),
  });

  const markRest = useMutation({
    mutationFn: (body: { from: string; to: string; dryRun?: boolean; includeWithProof?: boolean }) =>
      apiFetch<MarkRestResult>(`${base(engagementId)}/mark-rest`, {
        method: 'POST',
        body: JSON.stringify(body),
        fallbackError: body.dryRun ? 'Could not list the open filings.' : 'Could not mark the filings filed.',
      }),
    onSuccess: (_data, body) => {
      if (!body.dryRun) settle();
    },
  });

  return {
    data: state.data ?? null,
    loading: state.isLoading,
    error: state.error,
    setRoot,
    crawl,
    review,
    apply,
    markRest,
  };
}

/** The evidence folder found under the project's client folder; read only when asked. */
export function useEvidenceRootFinding(engagementId: string, enabled: boolean) {
  return useQuery({
    queryKey: ['onboarding-evidence-root', engagementId],
    queryFn: () => apiFetch<{ finding: EvidenceRootFinding }>(`${base(engagementId)}/root`, { fallbackError: 'Could not look in SharePoint.' }),
    enabled,
    staleTime: 60_000,
    retry: false,
  });
}

/** The folders inside one SharePoint folder, for picking the evidence folder by hand. */
export function useEvidenceFolders(engagementId: string, folderId: string | null) {
  return useQuery({
    queryKey: ['onboarding-evidence-folders', engagementId, folderId ?? ''],
    queryFn: () =>
      apiFetch<{ folders: EvidenceFolderEntry[] }>(`${base(engagementId)}/root?folderId=${encodeURIComponent(folderId as string)}`, {
        fallbackError: 'Could not list the folder.',
      }),
    enabled: Boolean(folderId),
    staleTime: 60_000,
    retry: false,
  });
}
