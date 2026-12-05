'use client';

import { useQuery } from '@tanstack/react-query';
import type { DocumentDto } from '@/db/repositories/documents';

/**
 * The client's indexed files (`GET /api/documents?engagementId=…`, scoped by role through
 * `listDocuments`), for the count on the record's Documents tab. The tab itself is the Vault
 * explorer for the client (`RecordVaultExplorer`).
 */
export function useRecordDocuments(engagementId: string) {
  return useQuery({
    queryKey: ['documents', 'engagement', engagementId],
    queryFn: async (): Promise<DocumentDto[]> => {
      const res = await fetch(`/api/documents?engagementId=${encodeURIComponent(engagementId)}`);
      const out = (await res.json().catch(() => ({}))) as { ok?: boolean; documents?: DocumentDto[] };
      if (!res.ok || !out.ok) throw new Error('Could not load the documents');
      return out.documents ?? [];
    },
    staleTime: 60_000,
  });
}
