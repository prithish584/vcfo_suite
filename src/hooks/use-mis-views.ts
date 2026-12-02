'use client';

import { useCallback, useSyncExternalStore } from 'react';
import { DEFAULT_VIEWS, parseViews, viewsParam, type MisSectionKey, type MisViews } from '@/lib/mis/views';

/**
 * MIS — the viewer's "Chart view" choice for each dashboard section (src/lib/mis/views.ts). A per-viewer
 * convenience kept in localStorage, so it survives a reload; the dashboard and the Export menu read
 * the same store, so an export draws its charts the way the screen shows them. Storage can be
 * missing or blocked (a private window): the defaults are used and nothing breaks.
 */

// v2 since 2 Dec 2026: the views are named ("P&L Composition"), not chart kinds; old values are ignored.
const KEY = 'vcfo.mis.views.v2';
const listeners = new Set<() => void>();
let cache: { raw: string | null; views: MisViews } = { raw: null, views: DEFAULT_VIEWS };

function read(): MisViews {
  let raw: string | null;
  try {
    raw = window.localStorage.getItem(KEY);
  } catch {
    return cache.views;
  }
  if (raw !== cache.raw) cache = { raw, views: parseViews(raw) };
  return cache.views;
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) fn();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(fn);
    window.removeEventListener('storage', onStorage);
  };
}

export function useMisViews(): { views: MisViews; setView: <K extends MisSectionKey>(section: K, view: MisViews[K]) => void } {
  const views = useSyncExternalStore(subscribe, read, () => DEFAULT_VIEWS);
  const setView = useCallback(<K extends MisSectionKey>(section: K, view: MisViews[K]) => {
    const next = viewsParam({ ...read(), [section]: view });
    try {
      window.localStorage.setItem(KEY, next);
    } catch {
      // Storage blocked: keep the choice for this page only.
    }
    cache = { raw: next, views: parseViews(next) };
    listeners.forEach((l) => l());
  }, []);
  return { views, setView };
}
