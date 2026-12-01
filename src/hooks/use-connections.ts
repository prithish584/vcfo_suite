'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ConnectionStatusDto } from '@/data/connections';

const KEY = ['connections'] as const;

async function json<T>(res: Response): Promise<T> {
  const out = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(out.error ?? String(res.status));
  return out;
}

/** Every connector's state for Settings > Connections (GET /api/connections). */
export function useConnections() {
  return useQuery({
    queryKey: KEY,
    staleTime: 30_000,
    retry: false,
    queryFn: async () => (await json<{ connections: ConnectionStatusDto[] }>(await fetch('/api/connections', { cache: 'no-store' }))).connections,
  });
}

/** Disconnects one connector through its existing route, then reads every status again. */
export function useDisconnectConnection() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (row: ConnectionStatusDto) => {
      if (!row.disconnect) throw new Error('cannot_disconnect');
      return json<unknown>(await fetch(row.disconnect.href, { method: row.disconnect.method }));
    },
    onSettled: () => qc.invalidateQueries({ queryKey: KEY }),
  });
}
