'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';

/**
 * VCFO Spectrum (F-299): from 640 px Ask VCFO is a floating card over the page, without a
 * scrim, so it can stay open while the person reads the page beside it. Under 640 px it fills
 * the screen.
 */
export type AskLayoutMode = 'float' | 'sheet';

/**
 * The two pop-up layouts (owner item F3, reworked 4 Dec 2026). Small floats at the bottom right;
 * Side is a full-height panel docked to the right edge. The old Large size is gone because it
 * looked like a full screen that was not one; full screen now opens the Ask VCFO page. The
 * person's choice is kept per user in localStorage.
 */
export type AskPanelSize = 'small' | 'side';

export const ASK_PANEL_SIZES: Record<AskPanelSize, { label: string; width: number; height: number | null }> = {
  small: { label: 'Floating card', width: 380, height: 560 },
  side: { label: 'Side panel', width: 440, height: null },
};

function modeFor(width: number): AskLayoutMode {
  return width >= 640 ? 'float' : 'sheet';
}

export function useAskLayoutMode(): AskLayoutMode {
  const [mode, setMode] = useState<AskLayoutMode>('float');
  useEffect(() => {
    const update = () => setMode(modeFor(window.innerWidth));
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  return mode;
}

function askSizeKey(userId: string | null | undefined): string {
  return `vcfo.ask.size.${userId ?? 'anon'}`;
}

/** A stored value from before the rework, such as 'large', falls back to the floating card. */
function isSize(v: unknown): v is AskPanelSize {
  return v === 'small' || v === 'side';
}

/** The pop-up size for this user, read from and saved to localStorage. */
export function useAskPanelSize(userId: string | null | undefined): [AskPanelSize, (size: AskPanelSize) => void] {
  const key = askSizeKey(userId);
  const [size, setSizeState] = useState<AskPanelSize>('small');
  useEffect(() => {
    try {
      const v = window.localStorage.getItem(key);
      setSizeState(isSize(v) ? v : 'small');
    } catch {
      // Storage blocked: the pop-up opens Small.
    }
  }, [key]);
  const setSize = useCallback(
    (next: AskPanelSize) => {
      setSizeState(next);
      try {
        window.localStorage.setItem(key, next);
      } catch {
        // Storage blocked: the size lasts for this page load only.
      }
    },
    [key],
  );
  return [size, setSize];
}

/**
 * Limits for resizing the pop-up by its edges (owner request, 4 Dec 2026). The floating card is
 * at least 340 x 420 and at most the window less a 24 px margin on each side; the docked side
 * panel is 360 px wide at least and 60% of the window at most. Arrow keys move a handle 20 px.
 */
export const ASK_RESIZE = { minW: 340, minH: 420, margin: 24, sideMinW: 360, sideMaxFrac: 0.6, step: 20 } as const;

export type AskSizeBounds = { minW: number; maxW: number; minH: number; maxH: number };

/** The custom sizes kept per user: fw and fh for the floating card, sw for the side panel. */
type StoredDims = { fw?: number; fh?: number; sw?: number };

function clamp(v: number, min: number, max: number): number {
  // The maximum wins when the window is smaller than the minimum, so the card stays on screen.
  return Math.min(Math.max(v, min), max);
}

function askDimsKey(userId: string | null | undefined): string {
  return `vcfo.ask.dims.${userId ?? 'anon'}`;
}

function readDims(key: string): StoredDims {
  try {
    const raw = window.localStorage.getItem(key);
    const v = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    const out: StoredDims = {};
    for (const k of ['fw', 'fh', 'sw'] as const) {
      if (typeof v[k] === 'number' && Number.isFinite(v[k])) out[k] = v[k] as number;
    }
    return out;
  } catch {
    return {};
  }
}

/**
 * The pop-up's custom width and height for this user, kept in localStorage beside the size
 * key. Stored values are clamped to the current window on every render, so they re-clamp when
 * the window is resized. `custom` says whether the person has resized each layout; without it
 * the pop-up keeps its default size.
 */
export function useAskPanelDims(userId: string | null | undefined) {
  const key = askDimsKey(userId);
  const [stored, setStored] = useState<StoredDims>({});
  const storedRef = useRef<StoredDims>({});
  const [viewport, setViewport] = useState<{ w: number; h: number } | null>(null);

  useEffect(() => {
    const v = readDims(key);
    storedRef.current = v;
    setStored(v);
  }, [key]);

  useEffect(() => {
    const update = () => setViewport({ w: window.innerWidth, h: window.innerHeight });
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  const floatBounds = useMemo<AskSizeBounds>(() => {
    const m = ASK_RESIZE.margin * 2;
    return viewport
      ? { minW: ASK_RESIZE.minW, maxW: viewport.w - m, minH: ASK_RESIZE.minH, maxH: viewport.h - m }
      : { minW: ASK_RESIZE.minW, maxW: Infinity, minH: ASK_RESIZE.minH, maxH: Infinity };
  }, [viewport]);

  const sideBounds = useMemo<AskSizeBounds>(
    () => ({
      minW: ASK_RESIZE.sideMinW,
      maxW: viewport ? Math.round(viewport.w * ASK_RESIZE.sideMaxFrac) : Infinity,
      minH: 0,
      maxH: Infinity,
    }),
    [viewport],
  );

  const def = ASK_PANEL_SIZES;
  const floatW = clamp(stored.fw ?? def.small.width, floatBounds.minW, floatBounds.maxW);
  const floatH = clamp(stored.fh ?? (def.small.height as number), floatBounds.minH, floatBounds.maxH);
  const sideWidth =
    stored.sw != null
      ? clamp(stored.sw, sideBounds.minW, sideBounds.maxW)
      : Math.min(def.side.width, viewport?.w ?? def.side.width);

  /** Changes the size; `persist` false keeps it in memory only (while a handle is dragged). */
  const update = useCallback(
    (patch: StoredDims, persist = true) => {
      const next: StoredDims = { ...storedRef.current, ...patch };
      for (const k of ['fw', 'fh', 'sw'] as const) if (next[k] == null) delete next[k];
      storedRef.current = next;
      setStored(next);
      if (!persist) return;
      try {
        if (Object.keys(next).length) window.localStorage.setItem(key, JSON.stringify(next));
        else window.localStorage.removeItem(key);
      } catch {
        // Storage blocked: the size lasts for this page load only.
      }
    },
    [key],
  );

  const commit = useCallback(() => update({}, true), [update]);

  return {
    viewport,
    floatBounds,
    sideBounds,
    float: { width: floatW, height: floatH },
    sideWidth,
    custom: { float: stored.fw != null || stored.fh != null, side: stored.sw != null },
    setFloat: (width: number, height: number, persist = true) => update({ fw: width, fh: height }, persist),
    setSide: (width: number, persist = true) => update({ sw: width }, persist),
    resetFloat: () => update({ fw: undefined, fh: undefined }),
    resetSide: () => update({ sw: undefined }),
    commit,
  };
}

/*
 * The docked side panel's width, shared with the shell so the page can make room for it. The
 * staff pop-up publishes it while it is open and docked; every other state publishes 0.
 */
let dockedWidth = 0;
const dockedListeners = new Set<() => void>();

export function setAskDockedWidth(width: number): void {
  if (width === dockedWidth) return;
  dockedWidth = width;
  dockedListeners.forEach((l) => l());
}

function subscribeDocked(l: () => void): () => void {
  dockedListeners.add(l);
  return () => dockedListeners.delete(l);
}

/**
 * Right padding the shell adds for the pop-up. The floating card sits over the page, so it
 * adds none; the docked side panel pushes the page by its current width, which follows the
 * panel's resize handle.
 */
export function useAskPushPadding(): number {
  return useSyncExternalStore(
    subscribeDocked,
    () => dockedWidth,
    () => 0,
  );
}
