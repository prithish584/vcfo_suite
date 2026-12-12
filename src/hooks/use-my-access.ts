'use client';

import { useQuery } from '@tanstack/react-query';
import { can, canOpen, type AccessHolder } from '@/lib/access/effective';

/**
 * The signed-in person's module keys (docs/specs/access-control/PLAN.md), from /api/access/me.
 * The sidebar, the page gate and module tabs read it. The API gate in src/auth/guards.ts is the
 * real lock; this only hides what the person cannot use.
 *
 * While the keys load, `ready` is false and every check answers true, so nothing flashes away and
 * no page is blocked by a slow request. A failed load also answers true: the API still refuses.
 */
export interface MyAccess {
  ready: boolean;
  holder: AccessHolder | null;
  can: (key: string) => boolean;
  canOpen: (moduleId: string) => boolean;
}

export const MY_ACCESS_QUERY_KEY = ['access-me'] as const;

export function useMyAccess(): MyAccess {
  const query = useQuery({
    queryKey: MY_ACCESS_QUERY_KEY,
    staleTime: 30_000,
    refetchOnWindowFocus: true,
    queryFn: async (): Promise<AccessHolder> => {
      const res = await fetch('/api/access/me', { cache: 'no-store' });
      if (!res.ok) throw new Error('access_failed');
      const body = (await res.json()) as { role: string; keys: string[] | null };
      return { role: body.role, access: body.keys };
    },
  });
  const holder = query.data ?? null;
  const ready = Boolean(holder);
  return {
    ready,
    holder,
    can: (key) => (ready ? can(holder, key) : true),
    canOpen: (moduleId) => (ready ? canOpen(holder, moduleId) : true),
  };
}
