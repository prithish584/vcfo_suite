'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AskSizeBounds } from '@/components/ask/use-ask-layout';

/**
 * The card agent panel's size (owner request, 17 Dec 2026: "move it, resize it, like the other
 * chatbot"). It opens 440 x 640 (or the window less a 24 px margin, when smaller) and can be resized
 * by its top and left edges (AskResizeHandles) between 340 x 360 and the window less 24 px on each
 * side. A custom size is kept per user in localStorage and clamped again when the window changes.
 */
export const CARD_AGENT_PANEL = { width: 440, height: 640, minW: 340, minH: 360, margin: 24 } as const;

type Stored = { w?: number; h?: number };

const keyOf = (userId: string | null | undefined) => `vcfo.agent.dims.${userId ?? 'anon'}`;

function clamp(v: number, min: number, max: number): number {
  // The maximum wins when the window is smaller than the minimum, so the panel stays on screen.
  return Math.min(Math.max(v, min), max);
}

function read(key: string): Stored {
  try {
    const raw = window.localStorage.getItem(key);
    const v = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    const out: Stored = {};
    if (typeof v.w === 'number' && Number.isFinite(v.w)) out.w = v.w;
    if (typeof v.h === 'number' && Number.isFinite(v.h)) out.h = v.h;
    return out;
  } catch {
    return {};
  }
}

export function useCardAgentPanelDims(userId: string | null | undefined) {
  const key = keyOf(userId);
  const [stored, setStored] = useState<Stored>({});
  const storedRef = useRef<Stored>({});
  const [viewport, setViewport] = useState<{ w: number; h: number } | null>(null);

  useEffect(() => {
    const v = read(key);
    storedRef.current = v;
    setStored(v);
  }, [key]);

  useEffect(() => {
    const update = () => setViewport({ w: window.innerWidth, h: window.innerHeight });
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  const bounds = useMemo<AskSizeBounds>(() => {
    const m = CARD_AGENT_PANEL.margin * 2;
    return viewport
      ? { minW: CARD_AGENT_PANEL.minW, maxW: viewport.w - m, minH: CARD_AGENT_PANEL.minH, maxH: viewport.h - m }
      : { minW: CARD_AGENT_PANEL.minW, maxW: Infinity, minH: CARD_AGENT_PANEL.minH, maxH: Infinity };
  }, [viewport]);

  const width = clamp(stored.w ?? CARD_AGENT_PANEL.width, bounds.minW, bounds.maxW);
  const height = clamp(stored.h ?? CARD_AGENT_PANEL.height, bounds.minH, bounds.maxH);

  /** Changes the size; `persist` false keeps it in memory only (while a handle is dragged). */
  const update = useCallback(
    (next: Stored, persist = true) => {
      const clean: Stored = {};
      if (next.w != null) clean.w = next.w;
      if (next.h != null) clean.h = next.h;
      storedRef.current = clean;
      setStored(clean);
      if (!persist) return;
      try {
        if (clean.w != null || clean.h != null) window.localStorage.setItem(key, JSON.stringify(clean));
        else window.localStorage.removeItem(key);
      } catch {
        // Storage blocked: the size lasts for this page load only.
      }
    },
    [key],
  );

  return {
    width,
    height,
    bounds,
    custom: stored.w != null || stored.h != null,
    set: (w: number, h: number, persist = true) => update({ w, h }, persist),
    commit: useCallback(() => update(storedRef.current, true), [update]),
    reset: () => update({}),
  };
}
