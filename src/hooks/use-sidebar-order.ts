'use client';

import { useCallback, useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { cleanNavOrder, type NavOrderSurface } from '@/lib/shell/nav-order';
import { toastError } from '@/lib/toast-errors';

/**
 * A person's own sidebar order (owner request, 14 Dec 2026). The server keeps it, so it is the
 * same on every laptop. A copy in this browser draws the sidebar in the person's order on the
 * first paint, before the server answers, so the rows do not jump on every page load.
 */

const CACHE_PREFIX = 'vcfo.sidebar.order.';

function cacheKey(surface: NavOrderSurface, userId: string) {
  return `${CACHE_PREFIX}${surface}.${userId}`;
}

function readCache(surface: NavOrderSurface, userId: string | undefined): string[] | null {
  if (!userId || typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(cacheKey(surface, userId));
    return raw ? cleanNavOrder(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

function writeCache(surface: NavOrderSurface, userId: string | undefined, order: string[] | null) {
  if (!userId || typeof window === 'undefined') return;
  try {
    if (order) window.localStorage.setItem(cacheKey(surface, userId), JSON.stringify(order));
    else window.localStorage.removeItem(cacheKey(surface, userId));
  } catch {
    /* No storage: the server copy still holds the order. */
  }
}

export function sidebarOrderQueryKey(surface: NavOrderSurface, userId: string | undefined) {
  return ['shell', 'sidebar-order', surface, userId ?? ''] as const;
}

async function fetchOrder(surface: NavOrderSurface): Promise<string[] | null> {
  const res = await fetch(`/api/shell/sidebar/order?surface=${surface}`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`Request failed (${res.status})`);
  const body = (await res.json()) as { order?: unknown };
  return cleanNavOrder(body.order);
}

async function putOrder(surface: NavOrderSurface, order: string[] | null): Promise<string[] | null> {
  const res = await fetch('/api/shell/sidebar/order', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ surface, order }),
  });
  if (!res.ok) throw new Error(`Request failed (${res.status})`);
  const body = (await res.json()) as { order?: unknown };
  return cleanNavOrder(body.order);
}

export function useSidebarOrder(surface: NavOrderSurface, userId: string | undefined) {
  const qc = useQueryClient();
  const key = sidebarOrderQueryKey(surface, userId);
  // The browser copy is read after mount, so the server render and the first client render match.
  const [cached, setCached] = useState<string[] | null>(null);
  useEffect(() => setCached(readCache(surface, userId)), [surface, userId]);

  const query = useQuery({
    queryKey: key,
    queryFn: async () => {
      const order = await fetchOrder(surface);
      writeCache(surface, userId, order);
      return order;
    },
    enabled: Boolean(userId),
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });

  const mutation = useMutation({
    mutationFn: (order: string[] | null) => putOrder(surface, order),
    onMutate: async (order) => {
      await qc.cancelQueries({ queryKey: key });
      const previous = qc.getQueryData<string[] | null>(key);
      qc.setQueryData(key, order);
      writeCache(surface, userId, order);
      setCached(order);
      return { previous: previous ?? null };
    },
    onError: (_err, _order, context) => {
      const previous = context?.previous ?? null;
      qc.setQueryData(key, previous);
      writeCache(surface, userId, previous);
      setCached(previous);
      toastError('Could not save the menu order', 'Your menu is back in its last saved order.');
    },
  });

  const { mutate } = mutation;
  const save = useCallback((order: string[] | null) => mutate(order), [mutate]);

  const order = query.data !== undefined ? query.data : cached;
  return { order, save, reset: useCallback(() => mutate(null), [mutate]), saving: mutation.isPending };
}
