'use client';

import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react';

/** Distance from the bottom right corner of the window, in px. */
export interface AskPanelPosition {
  right: number;
  bottom: number;
}

const DEFAULT: AskPanelPosition = { right: 20, bottom: 20 };
const MARGIN = 8;
const key = (userId: string | null | undefined) => `vcfo.ask.pos.${userId ?? 'anon'}`;

function read(userId: string | null | undefined): AskPanelPosition {
  if (typeof window === 'undefined') return DEFAULT;
  try {
    const raw = window.localStorage.getItem(key(userId));
    const parsed = raw ? (JSON.parse(raw) as Partial<AskPanelPosition>) : null;
    if (parsed && Number.isFinite(parsed.right) && Number.isFinite(parsed.bottom)) return { right: parsed.right!, bottom: parsed.bottom! };
  } catch {
    // A broken stored value falls back to the corner.
  }
  return DEFAULT;
}

/** Keeps the whole card inside the window. */
function clamp(pos: AskPanelPosition, width: number, height: number): AskPanelPosition {
  if (typeof window === 'undefined') return pos;
  const maxRight = Math.max(MARGIN, window.innerWidth - width - MARGIN);
  const maxBottom = Math.max(MARGIN, window.innerHeight - height - MARGIN);
  return {
    right: Math.round(Math.min(Math.max(pos.right, MARGIN), maxRight)),
    bottom: Math.round(Math.min(Math.max(pos.bottom, MARGIN), maxBottom)),
  };
}

/**
 * Where the floating Ask VCFO card sits (owner request, 4 Dec 2026: move it around the screen like
 * a window). The card is dragged by its header; buttons in the header still click. The place is
 * kept per user in this browser, always clamped inside the window (also after the window or the
 * card is resized), and a double click on the header puts it back in the bottom right corner.
 */
export function useAskPanelPosition(userId: string | null | undefined, width: number, height: number) {
  const [pos, setPos] = useState<AskPanelPosition>(DEFAULT);
  const [moving, setMoving] = useState(false);
  const drag = useRef<{ x: number; y: number; start: AskPanelPosition } | null>(null);
  const latest = useRef(pos);
  latest.current = pos;

  // A panel closed mid-drag (Esc, or a route change) must give text selection back to the page.
  useEffect(
    () => () => {
      if (drag.current) document.body.style.userSelect = '';
    },
    [],
  );

  useEffect(() => {
    setPos(clamp(read(userId), width, height));
    // Only on a new user; the size effect below keeps it in the window.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  useEffect(() => {
    const fit = () => setPos((p) => clamp(p, width, height));
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, [width, height]);

  const save = useCallback(
    (p: AskPanelPosition) => {
      try {
        window.localStorage.setItem(key(userId), JSON.stringify(p));
      } catch {
        // Private mode: the place lasts until reload.
      }
    },
    [userId],
  );

  const onPointerDown = (e: PointerEvent<HTMLElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    // Buttons, links and fields in the header keep working.
    if ((e.target as HTMLElement).closest('button, a, input, textarea, select, [role="button"]')) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, start: latest.current };
    document.body.style.userSelect = 'none';
    setMoving(true);
  };

  const onPointerMove = (e: PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d) return;
    setPos(clamp({ right: d.start.right - (e.clientX - d.x), bottom: d.start.bottom - (e.clientY - d.y) }, width, height));
  };

  const onPointerUp = (e: PointerEvent<HTMLElement>) => {
    if (!drag.current) return;
    drag.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    document.body.style.userSelect = '';
    setMoving(false);
    save(latest.current);
  };

  const reset = (e: { target: EventTarget }) => {
    if ((e.target as HTMLElement).closest('button, a, input, textarea, select, [role="button"]')) return;
    const p = clamp(DEFAULT, width, height);
    setPos(p);
    save(p);
  };

  return {
    pos,
    moving,
    handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp, onLostPointerCapture: onPointerUp, onDoubleClick: reset },
  };
}
