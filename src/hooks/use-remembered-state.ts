'use client';

import { useCallback, useEffect, useState } from 'react';

const PREFIX = 'vcfo:remember:';

/** Read one remembered value; null when absent, corrupt, rejected by `guard`, or storage throws. */
function readRemembered<T>(key: string, guard?: (v: unknown) => v is T): { value: T } | null {
  try {
    const raw = window.localStorage.getItem(PREFIX + key);
    if (raw === null) return null;
    const parsed: unknown = JSON.parse(raw);
    if (guard && !guard(parsed)) return null;
    return { value: parsed as T };
  } catch {
    return null;
  }
}

function writeRemembered(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    // Private mode or a full disk: the choice just is not remembered.
  }
}

/**
 * State that the browser remembers per person ("remember where the person was"). The first render
 * uses `fallback` so server and client agree; the stored value applies right after mount. URL
 * params still win: pass `skip = true` when the page was opened with its own params and the
 * stored value must not be restored (changes are still stored). A `null` key turns storage off.
 */
export function useRememberedState<T>(
  key: string | null,
  fallback: T,
  guard?: (v: unknown) => v is T,
  skip = false,
): [T, (next: T | ((prev: T) => T)) => void] {
  const [value, setValue] = useState<T>(fallback);
  useEffect(() => {
    if (skip || key === null) return;
    const stored = readRemembered<T>(key, guard);
    if (stored) setValue(stored.value);
    // The guard is a stable module-level function at every call site.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, skip]);
  const set = useCallback(
    (next: T | ((prev: T) => T)) => {
      setValue((prev) => {
        const resolved = typeof next === 'function' ? (next as (p: T) => T)(prev) : next;
        if (key !== null) writeRemembered(key, resolved);
        return resolved;
      });
    },
    [key],
  );
  return [value, set];
}
