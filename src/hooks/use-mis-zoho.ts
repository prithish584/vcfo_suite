'use client';

/**
 * MIS "Sync from Zoho" (src/db/repositories/mis/zoho.ts): the book's Zoho Books organisation and
 * the sync of a month's client revenue from its invoices. The sync stages a `sales` upload, which
 * waits for Apply like an uploaded file, so it refreshes the book's uploads and months as an
 * upload does.
 */
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { MisZohoDto, StagedUploadDto } from '@/lib/mis/wire';
import { misCall, misKeys } from './use-mis';

export type { MisZohoDto };

export const misZohoKey = (bookId: string) => ['mis', 'zoho', bookId] as const;

const json = (method: string, body: unknown): RequestInit => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

/**
 * The book's Zoho state (the query's `data`), and `setOrg` to choose the Zoho Books organisation
 * (an organisation id) or clear it (null). `setOrg` answers the new state and puts it in the cache.
 */
export function useMisZoho(bookId: string | null) {
  const qc = useQueryClient();
  const key = misZohoKey(bookId ?? '');
  const url = `/api/mis/books/${bookId}/zoho`;
  const query = useQuery({ queryKey: key, enabled: Boolean(bookId), queryFn: () => misCall<MisZohoDto>(url) });
  const setOrg = useMutation({
    mutationFn: (orgId: string | null) => misCall<MisZohoDto>(url, json('PUT', { orgId })),
    onSuccess: (state) => qc.setQueryData(key, state),
  });
  return { ...query, setOrg };
}

/** "Sync from Zoho" for one month: `mutate({ what: 'sales' })` stages the month's client revenue. */
export function useMisZohoSync(bookId: string, month: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { what: 'sales' | 'tb' }) => misCall<StagedUploadDto>(`/api/mis/books/${bookId}/months/${month}/zoho-sync`, json('POST', { what: input.what })),
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: misKeys.bookUploads(bookId) }), qc.invalidateQueries({ queryKey: misKeys.bookMonths(bookId) })]),
  });
}
