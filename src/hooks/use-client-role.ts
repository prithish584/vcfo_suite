'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { portalCardOn, type PortalCardDef } from '@/lib/access/client-portal';

/**
 * The Client role (docs/specs/access-control/ONE-APP.md, P6). The client Home asks `on(card)`
 * before it draws a card. While the role loads, or if the read fails, every card is on, so a slow
 * or failed request never hides a client's Home.
 */
export const CLIENT_ROLE_QUERY_KEY = ['access-client-role'] as const;

interface ClientRoleBody {
  keys: string[] | null;
  cards: PortalCardDef[];
}

export function useClientRole(enabled = true) {
  const query = useQuery({
    queryKey: CLIENT_ROLE_QUERY_KEY,
    enabled,
    staleTime: 60_000,
    queryFn: async (): Promise<ClientRoleBody> => {
      const res = await fetch('/api/access/client-role', { cache: 'no-store' });
      if (!res.ok) throw new Error('client_role_failed');
      return (await res.json()) as ClientRoleBody;
    },
  });
  const keys = query.data?.keys ?? null;
  return {
    ready: Boolean(query.data),
    keys,
    cards: query.data?.cards ?? [],
    on: (id: string) => portalCardOn(keys, id),
  };
}

export function useSaveClientRole() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (keys: string[]) => {
      const res = await fetch('/api/access/client-role', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ keys }),
      });
      const body = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; keys?: string[] };
      if (!res.ok || !body.ok) throw new Error(body.error ?? 'Could not save the Client role');
      return body.keys ?? [];
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: CLIENT_ROLE_QUERY_KEY }),
  });
}
