'use client';

/**
 * The client's Documents list (every file: requests, checklist uploads, the vault, the board
 * resolution). The Documents tab, the client portal and the staff "What is needed" card all read
 * this one query, so an upload in one place shows in the others after one refetch.
 */
import { useQuery } from '@tanstack/react-query';
import type { ClientDocumentsPayload } from '@/lib/client-portal/documents';

export const DOCS_KEY = ['client-portal', 'documents'] as const;

async function fetchClientDocuments(engagementId?: string): Promise<ClientDocumentsPayload> {
  const qs = engagementId ? `?engagement=${encodeURIComponent(engagementId)}` : '';
  const res = await fetch(`/api/client/documents${qs}`, { cache: 'no-store' });
  if (!res.ok) throw new Error(res.status === 404 ? 'none' : `documents ${res.status}`);
  return ((await res.json()) as { documents: ClientDocumentsPayload }).documents;
}

/** A client's own documents; staff pass the engagement they are viewing (and `enabled` false until they have one). */
export function useClientDocuments(engagementId?: string, enabled = true) {
  return useQuery({ queryKey: [...DOCS_KEY, engagementId ?? 'own'], queryFn: () => fetchClientDocuments(engagementId), enabled, staleTime: 15_000, retry: (n, e) => (e as Error).message !== 'none' && n < 2 });
}

/** Open link for one Documents file, for the engagement a staff member is viewing. */
export function documentFileUrl(ref: string, engagementId?: string): string {
  return `/api/client/documents/file?ref=${encodeURIComponent(ref)}${engagementId ? `&engagement=${encodeURIComponent(engagementId)}` : ''}`;
}
