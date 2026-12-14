'use client';

import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react';

/**
 * Where the floating Ask VCFO launcher sits (owner request, 14 Dec 2026: "drag and drop it
 * anywhere, so I can see the content behind it").
 *
 *  - `side` is the window edge it snaps to on release; `lift` is how far above the bottom edge
 *    it sits, in px. A lifted launcher shows the pill only: the robot grips the bottom edge.
 *  - A press that moves less than `THRESHOLD` px is a click, so the pill still opens the chat.
 *  - The place is kept per user in this browser (the same way as the chat card,
 *    `use-ask-panel-position.ts`) and is kept inside the window when it is resized.
 *  - Keyboard: Alt+Arrow Up and Down move it, Alt+Arrow Left and Right change the side, and
 *    Alt+Home puts it back in the bottom right corner.
 */
export interface AskLauncherPosition {
  side: 'left' | 'right';
  lift: number;
}

const DEFAULT: AskLauncherPosition = { side: 'right', lift: 0 };
/** Moves smaller than this are clicks. */
const THRESHOLD = 4;
/** One Alt+Arrow step, in px. */
const STEP = 24;
/** Room kept above the launcher at the top of the window, in px. */
const TOP_ROOM = 64;
const key = (userId: string | null | undefined) => `vcfo.ask.launcher.${userId ?? 'anon'}`;

function read(userId: string | null | undefined): AskLauncherPosition {
  if (typeof window === 'undefined') return DEFAULT;
  try {
    const raw = window.localStorage.getItem(key(userId));
    const p = raw ? (JSON.parse(raw) as Partial<AskLauncherPosition>) : null;
    if (p && (p.side === 'left' || p.side === 'right') && Number.isFinite(p.lift)) return { side: p.side, lift: p.lift! };
  } catch {
    // A broken stored value falls back to the corner.
  }
  return DEFAULT;
}

/** Keeps the launcher inside the window. */
export function clampLift(lift: number, height: number, windowHeight: number): number {
  const max = Math.max(0, windowHeight - height - TOP_ROOM);
  return Math.round(Math.min(Math.max(lift, 0), max));
}

/** The side a launcher snaps to: the nearer half of the window. */
export function sideFor(centerX: number, windowWidth: number): AskLauncherPosition['side'] {
  return centerX < windowWidth / 2 ? 'left' : 'right';
}

export function useAskLauncherPosition(userId: string | null | undefined, box: { current: HTMLElement | null }) {
  const [pos, setPos] = useState<AskLauncherPosition>(DEFAULT);
  /** The offset of a drag in progress, in px; null when nothing is being dragged. */
  const [offset, setOffset] = useState<{ x: number; y: number } | null>(null);
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  /** Set by a drag so the click that ends it does not open the chat. */
  const swallowClick = useRef(false);

  const height = () => box.current?.getBoundingClientRect().height ?? 48;

  const save = useCallback(
    (p: AskLauncherPosition) => {
      try {
        window.localStorage.setItem(key(userId), JSON.stringify(p));
      } catch {
        // Private mode: the place lasts until reload.
      }
    },
    [userId],
  );

  const place = useCallback(
    (p: AskLauncherPosition) => {
      const next = { side: p.side, lift: clampLift(p.lift, height(), window.innerHeight) };
      setPos(next);
      save(next);
    },
    // `height` reads the ref at call time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [save],
  );

  useEffect(() => {
    setPos(read(userId));
  }, [userId]);

  useEffect(() => {
    const fit = () => setPos((p) => ({ ...p, lift: clampLift(p.lift, height(), window.innerHeight) }));
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A launcher unmounted mid-drag must give text selection back to the page.
  useEffect(
    () => () => {
      if (drag.current) document.body.style.userSelect = '';
    },
    [],
  );

  const onPointerDown = (e: PointerEvent<HTMLElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, moved: false };
  };

  const onPointerMove = (e: PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d) return;
    const x = e.clientX - d.x;
    const y = e.clientY - d.y;
    if (!d.moved && Math.hypot(x, y) < THRESHOLD) return;
    if (!d.moved) {
      d.moved = true;
      document.body.style.userSelect = 'none';
    }
    setOffset({ x, y });
  };

  const onPointerUp = (e: PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    if (!d.moved) return;
    document.body.style.userSelect = '';
    swallowClick.current = true;
    const r = box.current?.getBoundingClientRect();
    setOffset(null);
    if (!r) return;
    // The box already carries the drag offset, so its rectangle is where it was let go.
    place({ side: sideFor(r.left + r.width / 2, window.innerWidth), lift: window.innerHeight - r.bottom });
  };

  /** Wrap the launcher's own click: a click that ends a drag does nothing. */
  const guardClick = (open: () => void) => (e: MouseEvent<HTMLElement>) => {
    if (swallowClick.current) {
      swallowClick.current = false;
      e.preventDefault();
      return;
    }
    open();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (!e.altKey) return;
    const p = pos;
    const moves: Record<string, AskLauncherPosition | undefined> = {
      ArrowUp: { ...p, lift: p.lift + STEP },
      ArrowDown: { ...p, lift: p.lift - STEP },
      ArrowLeft: { ...p, side: 'left' },
      ArrowRight: { ...p, side: 'right' },
      Home: DEFAULT,
    };
    const next = moves[e.key];
    if (!next) return;
    e.preventDefault();
    place(next);
  };

  return {
    pos,
    dragging: offset !== null,
    offset,
    guardClick,
    handlers: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp, onKeyDown },
  };
}
