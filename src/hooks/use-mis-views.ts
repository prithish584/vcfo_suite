'use client';

import { useCallback, useSyncExternalStore } from 'react';
import { chartsParam, DEFAULT_VIEWS, parseCharts, parseViews, viewsParam, type MisChartKind, type MisCharts, type MisSectionKey, type MisViews } from '@/lib/mis/views';

/**
 * MIS — the viewer's choices for the dashboard (src/lib/mis/views.ts): the "Chart view" of each
 * section (what is measured), its "Chart type" (donut, bar or line) and the currency (INR or USD).
 * Per-viewer conveniences kept in localStorage, so they survive a reload; the dashboard, the Expand
 * page and the Export menu read the same store, so an export draws what the screen shows. Storage
 * can be missing or blocked (a private window): the defaults are used and nothing breaks.
 */

export type MisCurrency = 'INR' | 'USD';

// v2 since 2 Dec 2026: the views are named ("P&L Composition"), not chart kinds; old values are ignored.
const VIEWS_KEY = 'vcfo.mis.views.v2';
const CHARTS_KEY = 'vcfo.mis.charts';
const CURRENCY_KEY = 'vcfo.mis.currency';

type State = {
  views: MisViews;
  charts: Partial<MisCharts>;
  currency: MisCurrency;
};
const DEFAULT_STATE: State = {
  views: DEFAULT_VIEWS,
  charts: {},
  currency: 'INR',
};
const listeners = new Set<() => void>();
let cache: { raw: string; state: State } = { raw: '', state: DEFAULT_STATE };

function get(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function set(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Storage blocked: the choice lasts for this page only (the cache below keeps it).
  }
}

function storageWorks(): boolean {
  try {
    return typeof window !== 'undefined' && Boolean(window.localStorage);
  } catch {
    return false;
  }
}

function read(): State {
  const v = get(VIEWS_KEY);
  const c = get(CHARTS_KEY);
  const cur = get(CURRENCY_KEY);
  const raw = `${v}|${c}|${cur}`;
  // Storage blocked (every read null) keeps this page's own choices; otherwise storage decides.
  if (raw !== cache.raw && (v !== null || c !== null || cur !== null || storageWorks())) {
    cache = {
      raw,
      state: {
        views: parseViews(v),
        charts: parseCharts(c),
        currency: cur === 'USD' ? 'USD' : 'INR',
      },
    };
  }
  return cache.state;
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  const onStorage = (e: StorageEvent) => {
    if (e.key === VIEWS_KEY || e.key === CHARTS_KEY || e.key === CURRENCY_KEY) fn();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(fn);
    window.removeEventListener('storage', onStorage);
  };
}

function write(next: State) {
  set(VIEWS_KEY, viewsParam(next.views));
  set(CHARTS_KEY, chartsParam(next.charts));
  set(CURRENCY_KEY, next.currency);
  cache = {
    raw: `${viewsParam(next.views)}|${chartsParam(next.charts)}|${next.currency}`,
    state: next,
  };
  listeners.forEach((l) => l());
}

export function useMisViews(): {
  views: MisViews;
  charts: Partial<MisCharts>;
  currency: MisCurrency;
  setView: <K extends MisSectionKey>(section: K, view: MisViews[K]) => void;
  setChart: (section: MisSectionKey, kind: MisChartKind) => void;
  setCurrency: (currency: MisCurrency) => void;
} {
  const state = useSyncExternalStore(subscribe, read, () => DEFAULT_STATE);
  const setView = useCallback(<K extends MisSectionKey>(section: K, view: MisViews[K]) => {
    const s = read();
    write({ ...s, views: { ...s.views, [section]: view } });
  }, []);
  const setChart = useCallback((section: MisSectionKey, kind: MisChartKind) => {
    const s = read();
    write({ ...s, charts: { ...s.charts, [section]: kind } });
  }, []);
  const setCurrency = useCallback((currency: MisCurrency) => write({ ...read(), currency }), []);
  return { ...state, setView, setChart, setCurrency };
}
