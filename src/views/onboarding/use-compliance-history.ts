'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ComplianceHistoryState, ComplianceHistoryView } from '@/db/repositories/compliance-history';
import { apiFetch } from '@/lib/projects/engagements-db';

export type { ComplianceHistoryState, ComplianceHistoryView };

export type AddHistoryInput = {
  obligationId: string;
  month: string;
  filedOn?: string | null;
  reference?: string | null;
  proofUrl?: string | null;
  note?: string | null;
};

const apiPath = (engagementId: string) => `/api/engagements/${encodeURIComponent(engagementId)}/history`;

export function historyQueryKey(engagementId: string): readonly [string, string] {
  return ['compliance-history', engagementId] as const;
}

/**
 * The filings a project did before go-live (`app/api/engagements/[id]/history/route.ts`), with
 * the two writes the Past filings step makes: add one and remove one.
 */
export function useComplianceHistory(engagementId: string) {
  const queryClient = useQueryClient();
  const key = historyQueryKey(engagementId);

  const query = useQuery({
    queryKey: key,
    queryFn: () => apiFetch<ComplianceHistoryState>(apiPath(engagementId), { fallbackError: 'Could not load the past filings.' }),
    staleTime: 10_000,
  });

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: key });
  };

  const add = useMutation({
    mutationFn: (body: AddHistoryInput) =>
      apiFetch<{ row: ComplianceHistoryView }>(apiPath(engagementId), {
        method: 'POST',
        body: JSON.stringify(body),
        fallbackError: 'Could not record the filing.',
      }),
    onSuccess: refresh,
  });

  const remove = useMutation({
    mutationFn: (historyId: string) =>
      apiFetch<{ ok: true }>(apiPath(engagementId), {
        method: 'DELETE',
        body: JSON.stringify({ historyId }),
        fallbackError: 'Could not remove the filing.',
      }),
    onSuccess: refresh,
  });

  return { state: query.data ?? null, isLoading: query.isLoading, error: query.error, refresh, add, remove };
}
