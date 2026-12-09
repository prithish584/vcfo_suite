'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/lib/projects/engagements-db';
import type { TrackerImportsState, TrackerImportView } from '@/db/repositories/compliance-imports';
import type { TrackerCandidates } from '@/lib/onboarding/import/sharepoint';
import { onboardingQueryKey } from '@/views/onboarding/use-project-onboarding';

/** What the alias route takes (`app/api/engagements/[id]/imports/[importId]/alias/route.ts`). */
export interface AliasChoice {
  act: string;
  form: string;
  target: 'obligation' | 'activity' | 'ignore';
  obligationId?: string | null;
  activityKey?: string | null;
  scope?: 'pair' | 'act';
}

type ImportPayload = { import: TrackerImportView };

const base = (engagementId: string) => `/api/engagements/${encodeURIComponent(engagementId)}/imports`;
const one = (engagementId: string, importId: string) => `${base(engagementId)}/${encodeURIComponent(importId)}`;

export const trackerImportsKey = (engagementId: string) => ['tracker-imports', engagementId] as const;
export const trackerImportKey = (engagementId: string, importId: string) => ['tracker-import', engagementId, importId] as const;

/** The page polls a publish this often while it runs. */
const POLL_MS = 2500;

/**
 * The project's tracker imports, the one on screen, and the writes the Import tracker step makes:
 * upload, pick from SharePoint, check again, map a row, suggest the profile, publish and resume.
 * A publish runs in the background, so the import on screen is polled while it is publishing.
 */
export function useTrackerImport(engagementId: string, importId: string | null) {
  const queryClient = useQueryClient();

  const list = useQuery({
    queryKey: trackerImportsKey(engagementId),
    queryFn: () => apiFetch<TrackerImportsState>(base(engagementId), { fallbackError: 'Could not load the tracker imports.' }),
    staleTime: 10_000,
  });

  const detail = useQuery({
    queryKey: trackerImportKey(engagementId, importId ?? ''),
    queryFn: () => apiFetch<ImportPayload>(one(engagementId, importId as string), { fallbackError: 'Could not load the import.' }),
    enabled: Boolean(importId),
    refetchInterval: (query) => (query.state.data?.import.status === 'publishing' ? POLL_MS : false),
  });

  /** Puts a fresh import on screen and reloads the list (and the onboarding, whose step may change). */
  const settle = (view: TrackerImportView) => {
    queryClient.setQueryData<ImportPayload>(trackerImportKey(engagementId, view.id), { import: view });
    void queryClient.invalidateQueries({ queryKey: trackerImportsKey(engagementId) });
  };
  const settleOnboarding = () => {
    void queryClient.invalidateQueries({ queryKey: onboardingQueryKey(engagementId) });
    void queryClient.invalidateQueries({ queryKey: ['engagement-obligations', engagementId] });
  };

  const upload = useMutation({
    mutationFn: (file: File) => {
      const form = new FormData();
      form.append('file', file);
      return apiFetch<ImportPayload>(base(engagementId), { method: 'POST', body: form, fallbackError: 'Could not read the tracker.' });
    },
    onSuccess: (data) => settle(data.import),
  });

  const pickSharepoint = useMutation({
    mutationFn: (pick: { driveId: string; itemId: string }) =>
      apiFetch<ImportPayload>(`${base(engagementId)}/sharepoint`, { method: 'POST', body: JSON.stringify(pick), fallbackError: 'Could not read the tracker.' }),
    onSuccess: (data) => settle(data.import),
  });

  const refresh = useMutation({
    mutationFn: (id: string) => apiFetch<ImportPayload>(one(engagementId, id), { method: 'POST', fallbackError: 'Could not check the import again.' }),
    onSuccess: (data) => settle(data.import),
  });

  const saveAlias = useMutation({
    mutationFn: ({ id, choice }: { id: string; choice: AliasChoice }) =>
      apiFetch<{ import: TrackerImportView | null }>(`${one(engagementId, id)}/alias`, {
        method: 'POST',
        body: JSON.stringify(choice),
        fallbackError: 'Could not save the mapping.',
      }),
    onSuccess: (data) => {
      if (data.import) settle(data.import);
    },
  });

  const suggestProfile = useMutation({
    mutationFn: ({ id, obligationIds }: { id: string; obligationIds?: string[] }) =>
      apiFetch<{ written: number; keptManual: string[]; obligationIds: string[]; import: TrackerImportView }>(`${one(engagementId, id)}/suggest-profile`, {
        method: 'POST',
        body: JSON.stringify(obligationIds ? { obligationIds } : {}),
        fallbackError: 'Could not change the compliance profile.',
      }),
    onSuccess: (data) => {
      settle(data.import);
      settleOnboarding();
    },
  });

  const publish = useMutation({
    mutationFn: ({ id, mode }: { id: string; mode: 'publish' | 'resume' }) =>
      apiFetch<ImportPayload & { via: 'queued' | 'inline' }>(`${one(engagementId, id)}/${mode}`, {
        method: 'POST',
        fallbackError: mode === 'publish' ? 'Could not start the publish.' : 'Could not resume the publish.',
      }),
    onSuccess: (data) => settle(data.import),
  });

  return {
    state: list.data ?? null,
    listLoading: list.isLoading,
    listError: list.error,
    view: detail.data?.import ?? null,
    viewLoading: detail.isLoading && Boolean(importId),
    upload,
    pickSharepoint,
    refresh,
    saveAlias,
    suggestProfile,
    publish,
    settleOnboarding,
  };
}

/** The Excel files in the project's SharePoint folder; read only when the picker is open. */
export function useTrackerCandidates(engagementId: string, open: boolean) {
  return useQuery({
    queryKey: ['tracker-candidates', engagementId],
    queryFn: () => apiFetch<TrackerCandidates>(`${base(engagementId)}/sharepoint`, { fallbackError: 'Could not list the SharePoint folder.' }),
    enabled: open,
    staleTime: 60_000,
    retry: false,
  });
}
