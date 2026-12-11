'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';

/**
 * The filter state of a compliance list (`?state=`, `?view=`, `?by=`, `?company=`).
 *
 * On its own page the state lives in the URL so a refresh keeps it. Embedded as a tab of
 * the staff client record (G-19) the same list keeps its state in memory, so a filter
 * click never navigates away from the record.
 */
export function useViewParams(path: string, embedded: boolean, memory?: { key: string; params: readonly string[] }) {
  const router = useRouter();
  const params = useSearchParams();
  const [local, setLocal] = useState<Record<string, string>>({});

  const get = useCallback((key: string): string | null => (embedded ? (local[key] ?? null) : params.get(key)), [embedded, local, params]);

  const set = useCallback(
    (next: Record<string, string | null>) => {
      if (embedded) {
        setLocal((cur) => {
          const out = { ...cur };
          for (const [key, value] of Object.entries(next)) {
            if (value === null || value === '') delete out[key];
            else out[key] = value;
          }
          return out;
        });
        return;
      }
      const search = new URLSearchParams(params.toString());
      for (const [key, value] of Object.entries(next)) {
        if (value === null || value === '') search.delete(key);
        else search.set(key, value);
      }
      const q = search.toString();
      router.replace(`${path}${q ? `?${q}` : ''}`, { scroll: false });
    },
    [embedded, params, path, router],
  );

  // P27: the listed params come back when the page opens with none of them in the URL.
  const first = useRef(true);
  const memoryKey = memory ? `vcfo:remember:${memory.key}` : null;
  const memoryParams = memory?.params.join(',') ?? '';
  useEffect(() => {
    if (embedded || !memoryKey) return;
    const names = memoryParams.split(',');
    if (first.current) {
      first.current = false;
      if (!params.toString()) {
        try {
          const raw: unknown = JSON.parse(window.localStorage.getItem(memoryKey) ?? 'null');
          const saved: Record<string, string> = {};
          if (typeof raw === 'object' && raw !== null) {
            for (const n of names) {
              const v = (raw as Record<string, unknown>)[n];
              if (typeof v === 'string' && v) saved[n] = v;
            }
          }
          if (Object.keys(saved).length > 0) {
            set(saved);
            return;
          }
        } catch {
          // Unreadable memory: start with the defaults.
        }
      }
    }
    try {
      window.localStorage.setItem(memoryKey, JSON.stringify(Object.fromEntries(names.map((n) => [n, params.get(n) ?? '']))));
    } catch {
      // Private mode: not remembered.
    }
  }, [embedded, memoryKey, memoryParams, params, set]);

  return useMemo(() => ({ get, set }), [get, set]);
}
