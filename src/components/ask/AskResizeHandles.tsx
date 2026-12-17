'use client';

import { useEffect, useRef, type KeyboardEvent, type PointerEvent } from 'react';
import { ASK_RESIZE, type AskSizeBounds } from './use-ask-layout';
import './ask-resize.css';

type Edge = 'nw' | 'n' | 'w';

const LABEL = 'Resize chat';

/**
 * Resize handles for the Ask VCFO pop-up (owner request, 4 Dec 2026). The floating card is
 * anchored at the bottom right, so only its free sides move: the top-left corner (with a small
 * neutral grip), the top edge and the left edge. The docked side panel gets its left edge only.
 * Edges stay invisible until hovered. Pointer capture makes mouse, pen and touch behave the
 * same; arrow keys on a focused handle move it 20 px; a double click restores the default size.
 * The staff pop-up, the client portal's chat and the card agent panel use this component.
 */
export function AskResizeHandles({
  layout,
  width,
  height,
  bounds,
  onResize,
  onCommit,
  onReset,
  onDragging,
  label = LABEL,
}: {
  layout: 'float' | 'side';
  /** The handles' accessible name (the GST Agent panel passes its own). */
  label?: string;
  width: number;
  height: number;
  bounds: AskSizeBounds;
  /** Called on every pointer move with the clamped size; it should not save yet. */
  onResize: (width: number, height: number) => void;
  /** Called when a drag ends or a key moved the handle; it saves the size. */
  onCommit: () => void;
  onReset: () => void;
  onDragging?: (dragging: boolean) => void;
}) {
  const drag = useRef<{ edge: Edge; x: number; y: number; w: number; h: number } | null>(null);
  const saved = useRef<{ userSelect: string; cursor: string } | null>(null);
  const edges: Edge[] = layout === 'float' ? ['nw', 'n', 'w'] : ['w'];

  const clampW = (w: number) => Math.min(Math.max(w, bounds.minW), bounds.maxW);
  const clampH = (h: number) => (layout === 'side' ? h : Math.min(Math.max(h, bounds.minH), bounds.maxH));

  // Text selection and the page cursor are turned off while a handle is dragged, and restored after.
  const lockBody = (edge: Edge) => {
    const b = document.body.style;
    saved.current = { userSelect: b.userSelect, cursor: b.cursor };
    b.userSelect = 'none';
    b.cursor = cursorFor(edge);
  };
  const unlockBody = () => {
    if (!saved.current) return;
    document.body.style.userSelect = saved.current.userSelect;
    document.body.style.cursor = saved.current.cursor;
    saved.current = null;
  };

  // A drag cut short by closing the pop-up still gives the page its selection back.
  useEffect(() => unlockBody, []);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>, edge: Edge) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { edge, x: e.clientX, y: e.clientY, w: width, h: height };
    lockBody(edge);
    onDragging?.(true);
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    // The card grows towards the top left, so moving the pointer left or up makes it bigger.
    const w = d.edge.includes('w') ? d.w + (d.x - e.clientX) : d.w;
    const h = d.edge.includes('n') ? d.h + (d.y - e.clientY) : d.h;
    onResize(Math.round(clampW(w)), Math.round(clampH(h)));
  };

  const endDrag = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    drag.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    unlockBody();
    onDragging?.(false);
    onCommit();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>, edge: Edge) => {
    const s = ASK_RESIZE.step;
    let w = width;
    let h = height;
    if (edge.includes('w')) {
      if (e.key === 'ArrowLeft') w += s;
      if (e.key === 'ArrowRight') w -= s;
    }
    if (edge.includes('n')) {
      if (e.key === 'ArrowUp') h += s;
      if (e.key === 'ArrowDown') h -= s;
    }
    if (w === width && h === height) return;
    e.preventDefault();
    e.stopPropagation();
    onResize(clampW(w), clampH(h));
    onCommit();
  };

  return (
    <>
      {edges.map((edge) => {
        const vertical = edge !== 'n';
        return (
          // A focusable separator with aria-valuenow is an interactive widget in WAI-ARIA (a resize
          // handle), but jsx-a11y treats every separator as static. Keyboard resize is handled below.
          // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
          <div
            key={edge}
            role="separator"
            // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- focusable separator, see above
            tabIndex={0}
            aria-label={label}
            aria-orientation={vertical ? 'vertical' : 'horizontal'}
            aria-valuenow={vertical ? width : height}
            aria-valuemin={vertical ? bounds.minW : bounds.minH}
            aria-valuemax={Number.isFinite(vertical ? bounds.maxW : bounds.maxH) ? (vertical ? bounds.maxW : bounds.maxH) : undefined}
            title="Drag to resize. Double-click to reset."
            data-layout={layout}
            className={`ask-rz ask-rz-${edge}`}
            onPointerDown={(e) => onPointerDown(e, edge)}
            onPointerMove={onPointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            onLostPointerCapture={endDrag}
            onDoubleClick={onReset}
            onKeyDown={(e) => onKeyDown(e, edge)}
          />
        );
      })}
    </>
  );
}

function cursorFor(edge: Edge): string {
  return edge === 'nw' ? 'nwse-resize' : edge === 'n' ? 'ns-resize' : 'ew-resize';
}
