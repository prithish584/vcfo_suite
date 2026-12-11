'use client';

/**
 * The journey as an expandable tree, left to right, on a light canvas with no dependency: the
 * edges are one SVG, the nodes are HTML cards on top, and both sit in one transformed layer
 * (the way canvas libraries do it, and it avoids Safari's foreignObject bugs).
 *
 * - Click a card to open its panel; the ▸/▾ toggle opens or closes its branch. The current path
 *   starts open.
 * - Two modes, kept in localStorage. "Move map" (the default, a hand tool): a drag anywhere,
 *   cards included, pans the view, and a tap on a card still opens it. "Arrange cards": drag a
 *   card to move it and drag the background to pan. Moved positions are kept in localStorage per
 *   engagement and root ("Reset layout" clears them).
 * - The wheel or a two-finger pinch zooms; with the canvas focused, the arrow keys pan by 60px
 *   and + / - zoom.
 * - Below 640px the same tree is an accordion list, because dragging is hard on phones.
 *
 * Loaded with `next/dynamic` (`ssr: false`), so `window` is always there.
 */
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as RPointerEvent,
} from 'react';
import { Hand, Maximize2, Minus, Move, Plus, RotateCcw, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { HelpHint } from '@/components/ui/help-hint';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { StepMark } from '@/components/ui/step-track';
import { Bar } from '../../incorporation/spectrum';
import type { JNode } from './journey-model';
import { NODE_H, NODE_W, layoutTree, parseSavedView } from './layout';
import { STATUS_BAR, STATUS_WORD, markOf, pctOf, readStore, useNarrow, writeStore } from './status';

type Pt = { x: number; y: number };
type View = { x: number; y: number; k: number };
type Mode = 'move' | 'arrange';
type Drag =
  | { kind: 'node'; id: string; start: Pt; from: Pt; moved: boolean; last?: Pt }
  /** `tap` is the card the pan started on in move mode: a press that never moves selects it. */
  | { kind: 'pan'; start: Pt; from: View; moved: boolean; tap?: string }
  | { kind: 'pinch'; dist: number; mid: Pt; from: View };

const MIN_K = 0.35;
const MAX_K = 1.75;
const PAD = 24;
/** The zoom range of the first view: never so small the labels are hard to read, never above 1. */
const READ_MIN = 0.75;
const READ_MAX = 1;
const KEY_STEP = 60;
const MODE_KEY = 'vcfo.journey.tree-mode';
const clampK = (k: number) => Math.min(MAX_K, Math.max(MIN_K, k));

const HINT: Record<Mode, string> = {
  move: 'Drag anywhere to move the map · scroll or pinch to zoom · click a card for details',
  arrange: 'Drag a card to move it · drag the background to move the map · Reset layout puts cards back',
};

function loadMode(): Mode {
  return readStore(MODE_KEY) === 'arrange' ? 'arrange' : 'move';
}

function loadMoved(key: string): Record<string, Pt> {
  const raw = readStore(key);
  if (!raw) return {};
  try {
    const v = JSON.parse(raw) as unknown;
    return v && typeof v === 'object' ? (v as Record<string, Pt>) : {};
  } catch {
    return {};
  }
}

/** The bounding box of some laid-out nodes, in canvas units. */
function boundsOf(nodes: Pt[]) {
  const minX = Math.min(...nodes.map((n) => n.x));
  const minY = Math.min(...nodes.map((n) => n.y));
  return { minX, minY, w: Math.max(...nodes.map((n) => n.x)) + NODE_W - minX, h: Math.max(...nodes.map((n) => n.y)) + NODE_H - minY };
}

/** A smoothstep edge: out of the parent's right side, one vertical run, into the child's left side. */
function edgePath(a: Pt, b: Pt): string {
  const x1 = a.x + NODE_W;
  const y1 = a.y + NODE_H / 2;
  const x2 = b.x;
  const y2 = b.y + NODE_H / 2;
  const dy = y2 - y1;
  if (Math.abs(dy) < 1) return `M${x1},${y1} L${x2},${y2}`;
  const mx = x1 + (x2 - x1) / 2;
  const sx = Math.sign(x2 - x1) || 1;
  const sy = Math.sign(dy);
  const r = Math.min(8, Math.abs(dy) / 2, Math.abs(x2 - x1) / 2);
  return [
    `M${x1},${y1}`,
    `H${mx - sx * r}`,
    `Q${mx},${y1} ${mx},${y1 + sy * r}`,
    `V${y2 - sy * r}`,
    `Q${mx},${y2} ${mx + sx * r},${y2}`,
    `H${x2}`,
  ].join(' ');
}

function Toggle({ open, label, onToggle }: { open: boolean; label: string; onToggle: () => void }) {
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-label={`${open ? 'Close' : 'Open'} ${label}`}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
      className="grid h-6 w-6 flex-none cursor-pointer place-items-center rounded-[4px] text-[12px] text-ink-muted hover:bg-surface-sunken hover:text-ink"
    >
      {open ? '▾' : '▸'}
    </button>
  );
}

function NodeCard({
  node,
  open,
  onPath,
  cursor,
  onToggle,
  onSelect,
}: {
  node: JNode;
  open: boolean;
  onPath: boolean;
  /** The card's cursor class for the canvas mode (`cursor-grab` or `cursor-move`). */
  cursor: string;
  onToggle: () => void;
  onSelect: () => void;
}) {
  const mark = markOf(node.status);
  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={`${node.label}: ${node.done} of ${node.total}, ${STATUS_WORD[node.status]}`}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect();
        }
      }}
      className={cn(
        'flex h-full w-full select-none items-center gap-2.5 rounded-md border-1.5 bg-surface-raised px-3 shadow-sm outline-none focus-visible:ring-2 focus-visible:ring-brand',
        cursor,
        onPath ? 'border-brand-line' : 'border-line',
      )}
    >
      <StepMark state={mark.state} tone={mark.tone} size={20} />
      <div className="grid min-w-0 flex-1 gap-1.5">
        <span className="line-clamp-2 text-[13px] font-medium leading-tight text-ink" title={node.label}>
          {node.label}
        </span>
        <span className="flex items-center gap-2">
          <Bar pct={pctOf(node)} tone={STATUS_BAR[node.status]} height={4} className="flex-1" />
          <span className="text-[11.5px] tabular-nums text-ink-muted">
            {node.done}/{node.total}
          </span>
        </span>
      </div>
      {node.children.length ? <Toggle open={open} label={node.label} onToggle={onToggle} /> : null}
    </div>
  );
}

/** Phones: the same tree as a nested accordion list. */
function Accordion({
  node,
  depth,
  expanded,
  onToggle,
  onSelect,
}: {
  node: JNode;
  depth: number;
  expanded: Set<string>;
  onToggle: (id: string) => void;
  onSelect: (n: JNode) => void;
}) {
  const open = expanded.has(node.id);
  const mark = markOf(node.status);
  return (
    <li>
      <div className="flex items-center gap-2 border-t border-line-soft py-2 pr-2" style={{ paddingLeft: 8 + depth * 16 }}>
        {node.children.length ? <Toggle open={open} label={node.label} onToggle={() => onToggle(node.id)} /> : <span className="w-6 flex-none" />}
        <StepMark state={mark.state} tone={mark.tone} size={18} />
        <button type="button" onClick={() => onSelect(node)} className="min-w-0 flex-1 truncate text-left text-[13.5px] font-medium text-ink">
          {node.label}
        </button>
        <span className="text-[12px] tabular-nums text-ink-muted">
          {node.done}/{node.total}
        </span>
      </div>
      {open && node.children.length ? (
        <ul>
          {node.children.map((c) => (
            <Accordion key={c.id} node={c} depth={depth + 1} expanded={expanded} onToggle={onToggle} onSelect={onSelect} />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

const ICON =
  'grid size-7 cursor-pointer place-items-center rounded-[4px] text-ink-muted hover:bg-surface-sunken hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand';

/** One icon button of the map's control group: the label is the aria-label and the hover tip. */
function MapButton({ label, Icon, pressed, onClick }: { label: string; Icon: LucideIcon; pressed?: boolean; onClick: () => void }) {
  return (
    <Tooltip delayDuration={150}>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={label}
          aria-pressed={pressed}
          onClick={onClick}
          className={cn(ICON, pressed && 'bg-brand-soft text-brand-text')}
        >
          <Icon className="size-4" strokeWidth={1.8} aria-hidden="true" />
        </button>
      </TooltipTrigger>
      <TooltipContent side="top" className="px-2 py-1 text-xs">
        {label}
      </TooltipContent>
    </Tooltip>
  );
}

export function JourneyTree({
  root,
  currentPath,
  open = [],
  storageKey,
  onSelect,
  reduce = false,
}: {
  root: JNode;
  /** Ids from the root to the current leaf: they start open and their edges are drawn live. */
  currentPath: string[];
  /** More ids to start open (the selected stop). */
  open?: string[];
  /** localStorage key for moved positions, one per engagement and root. */
  storageKey: string;
  onSelect: (node: JNode) => void;
  reduce?: boolean;
}) {
  const narrow = useNarrow();
  const [expanded, setExpanded] = useState(() => new Set([root.id, ...currentPath, ...open]));
  const [moved, setMoved] = useState<Record<string, Pt>>(() => loadMoved(storageKey));
  const [view, setView] = useState<View>({ x: PAD, y: PAD, k: 1 });
  const viewKey = `${storageKey}.view`;
  /** The pan and zoom this person left last time; it replaces the automatic fit on load. */
  const savedView = useRef(parseSavedView(readStore(viewKey)));
  /** True once the person moved or zoomed the map; only then is the view written to storage. */
  const userView = useRef(false);
  const setUserView = useCallback((next: View | ((v: View) => View)) => {
    userView.current = true;
    setView(next);
  }, []);
  const [mode, setModeState] = useState<Mode>(loadMode);
  const [panning, setPanning] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  /** Every pointer that is down on the canvas, for the two-finger pinch. */
  const pointers = useRef(new Map<number, Pt>());
  const onPath = useMemo(() => new Set(currentPath), [currentPath]);
  const hintId = useId();

  const base = useMemo(() => layoutTree(root, expanded), [root, expanded]);
  const pos = useCallback((id: string, fallback: Pt): Pt => moved[id] ?? fallback, [moved]);
  const placed = useMemo(() => base.nodes.map((n) => ({ ...n, ...pos(n.id, n) })), [base, pos]);
  const at = useMemo(() => Object.fromEntries(placed.map((n) => [n.id, n])), [placed]);

  const toggle = useCallback(
    (id: string) =>
      setExpanded((s) => {
        const next = new Set(s);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      }),
    [],
  );

  /** "Fit": every node inside the canvas, centred, at any zoom up to 1. */
  const fitTo = useCallback((nodes: Pt[]) => {
    const el = box.current;
    if (!el || !nodes.length) return;
    const { width, height } = el.getBoundingClientRect();
    const { minX, minY, w, h } = boundsOf(nodes);
    const k = clampK(Math.min(1, (width - PAD * 2) / w, (height - PAD * 2) / h));
    setView({ k, x: (width - w * k) / 2 - minX * k, y: (height - h * k) / 2 - minY * k });
  }, []);
  const fit = () => {
    userView.current = false;
    writeStore(viewKey, null);
    fitTo(placed);
  };

  /**
   * The first view: the stage's open subtree at a readable zoom (READ_MIN to READ_MAX). Each axis
   * that fits is centred. When the tree is taller than the canvas, the view centres the first of
   * `keys` that fits (for example the stage root with its branches and the current step, then the
   * root with the current step), else the last node of the last list (the current step). It never
   * scrolls past the first or last row.
   */
  const frame = useCallback((nodes: Pt[], keys: Pt[][]) => {
    const el = box.current;
    if (!el || !nodes.length) return;
    const { width, height } = el.getBoundingClientRect();
    const { minX, minY, w, h } = boundsOf(nodes);
    const availW = width - PAD * 2;
    const availH = height - PAD * 2;
    const k = Math.min(READ_MAX, Math.max(READ_MIN, Math.min(availW / w, availH / h)));
    const x = w * k <= availW ? (width - w * k) / 2 - minX * k : PAD - minX * k;
    let y: number;
    if (h * k <= availH) y = (height - h * k) / 2 - minY * k;
    else {
      const top = PAD - minY * k;
      const bottom = height - PAD - (minY + h) * k;
      const fits = keys.map((ks) => (ks.length ? boundsOf(ks) : null)).find((b) => b && b.h * k <= availH);
      const last = keys[keys.length - 1]?.at(-1);
      const fy = fits ? fits.minY + fits.h / 2 : last ? last.y + NODE_H / 2 : minY + h / 2;
      y = Math.min(top, Math.max(bottom, height / 2 - fy * k));
    }
    setView({ k, x, y });
  }, []);

  // Frame the stage once the canvas is on screen (and again when the phone accordion gives way
  // to it), keeping the current step in view.
  const placedRef = useRef(placed);
  useEffect(() => {
    placedRef.current = placed;
  });
  useEffect(() => {
    if (narrow) return;
    if (savedView.current) {
      setView(savedView.current);
      return;
    }
    const nodes = placedRef.current;
    const focusId = [...currentPath].reverse().find((id) => nodes.some((n) => n.id === id));
    const focus = nodes.find((n) => n.id === focusId);
    const root = nodes[0];
    const branches = nodes.filter((n) => n.depth <= 1);
    frame(nodes, focus ? [[...branches, focus], root ? [root, focus] : [], [focus]] : [branches]);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only on mount and on the phone switch
  }, [narrow, frame]);

  // The wheel zooms around the pointer; a non-passive listener so the page does not scroll.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const px = e.clientX - r.left;
      const py = e.clientY - r.top;
      setUserView((v) => {
        const k = clampK(v.k * Math.exp(-e.deltaY * 0.0015));
        return { k, x: px - ((px - v.x) * k) / v.k, y: py - ((py - v.y) * k) / v.k };
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [narrow, setUserView]);

  // Remember the view per person once they have moved or zoomed it ("Fit" and "Reset layout" clear it).
  useEffect(() => {
    if (userView.current) writeStore(viewKey, JSON.stringify(view));
  }, [view, viewKey]);

  const setMode = (next: Mode) => {
    setModeState(next);
    writeStore(MODE_KEY, next);
  };

  const zoom = (f: number) => {
    const el = box.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    setUserView((v) => {
      const k = clampK(v.k * f);
      return { k, x: width / 2 - ((width / 2 - v.x) * k) / v.k, y: height / 2 - ((height / 2 - v.y) * k) / v.k };
    });
  };

  const reset = () => {
    setMoved({});
    writeStore(storageKey, null);
    writeStore(viewKey, null);
    userView.current = false;
    fitTo(base.nodes);
  };

  /** Starts a pinch from the two pointers that are down, replacing any one-pointer drag. */
  const startPinch = () => {
    const [a, b] = [...pointers.current.values()];
    const r = box.current?.getBoundingClientRect();
    if (!a || !b || !r) return;
    drag.current = {
      kind: 'pinch',
      dist: Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)),
      mid: { x: (a.x + b.x) / 2 - r.left, y: (a.y + b.y) / 2 - r.top },
      from: view,
    };
    setPanning(false);
  };

  const down = (e: RPointerEvent, id?: string) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (id) e.stopPropagation();
    const start = { x: e.clientX, y: e.clientY };
    pointers.current.set(e.pointerId, start);
    box.current?.setPointerCapture(e.pointerId);
    if (pointers.current.size === 2) {
      startPinch();
      return;
    }
    if (pointers.current.size > 2) return;
    drag.current =
      id && mode === 'arrange'
        ? { kind: 'node', id, start, from: at[id] ?? { x: 0, y: 0 }, moved: false }
        : { kind: 'pan', start, from: view, moved: false, tap: id };
  };
  const move = (e: RPointerEvent) => {
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const d = drag.current;
    if (!d) return;
    if (d.kind === 'pinch') {
      const [a, b] = [...pointers.current.values()];
      const r = box.current?.getBoundingClientRect();
      if (!a || !b || !r) return;
      const k = clampK(d.from.k * (Math.hypot(b.x - a.x, b.y - a.y) / d.dist));
      const mx = (a.x + b.x) / 2 - r.left;
      const my = (a.y + b.y) / 2 - r.top;
      // Keep the content under the first midpoint under the moving midpoint.
      setUserView({ k, x: mx - ((d.mid.x - d.from.x) * k) / d.from.k, y: my - ((d.mid.y - d.from.y) * k) / d.from.k });
      return;
    }
    const dx = e.clientX - d.start.x;
    const dy = e.clientY - d.start.y;
    if (!d.moved && Math.hypot(dx, dy) < 4) return;
    if (!d.moved && d.kind === 'pan') setPanning(true);
    d.moved = true;
    if (d.kind === 'pan') setUserView({ ...d.from, x: d.from.x + dx, y: d.from.y + dy });
    else {
      const p = { x: d.from.x + dx / view.k, y: d.from.y + dy / view.k };
      d.last = p;
      setMoved((m) => ({ ...m, [d.id]: p }));
    }
  };
  const up = (e: RPointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (box.current?.hasPointerCapture(e.pointerId)) box.current.releasePointerCapture(e.pointerId);
    const d = drag.current;
    if (d?.kind === 'pinch') {
      // The pinch ends the gesture: the finger left behind does not start a pan or a tap.
      if (!pointers.current.size) drag.current = null;
      return;
    }
    drag.current = null;
    setPanning(false);
    if (!d || e.type === 'pointercancel') return;
    if (d.kind === 'pan') {
      const n = !d.moved && d.tap ? at[d.tap] : undefined;
      if (n) onSelect(n.node);
      return;
    }
    if (d.moved) {
      if (d.last) writeStore(storageKey, JSON.stringify({ ...moved, [d.id]: d.last }));
    } else {
      const n = at[d.id];
      if (n) onSelect(n.node);
    }
  };

  const onKey = (e: ReactKeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const pan: Record<string, Pt> = {
      ArrowLeft: { x: KEY_STEP, y: 0 },
      ArrowRight: { x: -KEY_STEP, y: 0 },
      ArrowUp: { x: 0, y: KEY_STEP },
      ArrowDown: { x: 0, y: -KEY_STEP },
    };
    const step = pan[e.key];
    if (step) {
      e.preventDefault();
      setUserView((v) => ({ ...v, x: v.x + step.x, y: v.y + step.y }));
    } else if (e.key === '+' || e.key === '=') {
      e.preventDefault();
      zoom(1.2);
    } else if (e.key === '-' || e.key === '_') {
      e.preventDefault();
      zoom(1 / 1.2);
    }
  };

  const cardCursor = panning ? 'cursor-grabbing' : mode === 'move' ? 'cursor-grab' : 'cursor-move';

  if (narrow) {
    return (
      <ul className="overflow-hidden rounded-md border border-line bg-surface-raised [&>li:first-child>div]:border-t-0">
        <Accordion node={root} depth={0} expanded={expanded} onToggle={toggle} onSelect={onSelect} />
      </ul>
    );
  }

  return (
    <TooltipProvider delayDuration={150}>
    <div className="relative">
      {/* The canvas is one keyboard-operable widget (role "application" so screen readers pass the
          arrow keys through): focus it, then the arrow keys pan and + / - zoom. jsx-a11y does not
          count "application" as interactive, hence the two disables. */}
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
      <div
        ref={box}
        role="application"
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        tabIndex={0}
        aria-label="Journey map. Use the arrow keys to move the map and plus or minus to zoom."
        aria-describedby={hintId}
        onKeyDown={onKey}
        className={cn(
          'relative h-[440px] touch-none overflow-hidden rounded-md border border-line bg-surface-sunken outline-none focus-visible:ring-2 focus-visible:ring-brand',
          panning ? 'cursor-grabbing' : 'cursor-grab',
        )}
        style={{ backgroundImage: 'radial-gradient(oklch(var(--line)) 1px, transparent 1px)', backgroundSize: '18px 18px' }}
        onPointerDown={(e) => down(e)}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
      >
        <div className="absolute left-0 top-0" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})`, transformOrigin: '0 0' }}>
          <svg className="pointer-events-none absolute left-0 top-0" width={1} height={1} style={{ overflow: 'visible' }} aria-hidden>
            {base.edges.map((e) => {
              const a = at[e.from];
              const b = at[e.to];
              if (!a || !b) return null;
              const live = onPath.has(e.from) && onPath.has(e.to);
              return (
                <path
                  key={`${e.from}>${e.to}`}
                  d={edgePath(a, b)}
                  fill="none"
                  className={live ? 'stroke-brand' : 'stroke-line-strong'}
                  strokeWidth={live ? 2 : 1.5}
                  strokeDasharray={live && !reduce ? '6 4' : undefined}
                >
                  {live && !reduce ? <animate attributeName="stroke-dashoffset" from="20" to="0" dur="1s" repeatCount="indefinite" /> : null}
                </path>
              );
            })}
          </svg>
          {placed.map((n) => (
            <div key={n.id} className="absolute" style={{ left: n.x, top: n.y, width: NODE_W, height: NODE_H }} onPointerDown={(e) => down(e, n.id)}>
              <NodeCard
                node={n.node}
                open={expanded.has(n.id)}
                onPath={onPath.has(n.id)}
                cursor={cardCursor}
                onToggle={() => toggle(n.id)}
                onSelect={() => onSelect(n.node)}
              />
            </div>
          ))}
        </div>
      </div>
      {/* The helper line lives behind a "?" and the controls are one small icon group, both inside the
          map, so nothing sits above it. The overlay stops pointer-downs so a click never starts a pan. */}
      <span id={hintId} className="sr-only">
        {HINT[mode]}
      </span>
      <div className="absolute bottom-2 left-2" onPointerDown={(e) => e.stopPropagation()}>
        <HelpHint text={HINT[mode]} className="size-7 hover:bg-surface-sunken" />
      </div>
      <div
        className="absolute bottom-2 right-2 flex items-center gap-0.5 rounded-md border border-line bg-surface-raised p-0.5 shadow-sm"
        role="toolbar"
        aria-label="Map controls"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <MapButton label="Move map" Icon={Hand} pressed={mode === 'move'} onClick={() => setMode('move')} />
        <MapButton label="Arrange cards" Icon={Move} pressed={mode === 'arrange'} onClick={() => setMode('arrange')} />
        <MapButton label="Zoom in" Icon={Plus} onClick={() => zoom(1.2)} />
        <MapButton label="Zoom out" Icon={Minus} onClick={() => zoom(1 / 1.2)} />
        <MapButton label="Fit" Icon={Maximize2} onClick={fit} />
        <MapButton label="Reset layout" Icon={RotateCcw} onClick={reset} />
      </div>
    </div>
    </TooltipProvider>
  );
}
