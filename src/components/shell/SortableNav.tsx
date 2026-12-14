'use client';

import { useCallback, type CSSProperties, type ReactNode } from 'react';
import {
  DndContext,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
  type Modifier,
} from '@dnd-kit/core';
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical } from 'lucide-react';
import { moveNavKey } from '@/lib/shell/nav-order';

/**
 * Drag to reorder the sidebar (owner request, 14 Dec 2026). Each row gets a small grip at its
 * RIGHT end (never before the row): it shows while the row is hovered or focused, so the menu looks
 * the same as before at rest. Only the grip starts a drag, so a click on the row still opens the
 * page. The keyboard works too: focus the grip, Space to pick the row up, the arrows to move it,
 * Space to drop, Escape to cancel.
 */

/** Rows only move up and down. */
const verticalOnly: Modifier = ({ transform }) => ({ ...transform, x: 0 });

export function SortableNavList({
  id,
  keys,
  onReorder,
  children,
}: {
  /** A stable id, so the server and the browser render the same accessibility ids. */
  id: string;
  keys: string[];
  /** The new order of `keys` after a drop. */
  onReorder: (next: string[]) => void;
  children: ReactNode;
}) {
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    // A short press picks a row up on a phone, so a swipe still scrolls the menu.
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      keyboardCodes: { start: ['Space', 'Enter'], cancel: ['Escape'], end: ['Space', 'Enter'] },
    }),
  );
  const onDragEnd = useCallback(
    (event: DragEndEvent) => {
      const { active, over } = event;
      if (!over || active.id === over.id) return;
      onReorder(moveNavKey(keys, String(active.id), String(over.id)));
    },
    [keys, onReorder],
  );
  // Always drawn (also on the rail), so switching between the rail and the open sidebar never
  // remounts the rows. A row that may not move simply has no grip.
  return (
    <DndContext id={id} sensors={sensors} collisionDetection={closestCenter} modifiers={[verticalOnly]} onDragEnd={onDragEnd}>
      <SortableContext items={keys} strategy={verticalListSortingStrategy}>
        {children}
      </SortableContext>
    </DndContext>
  );
}

/**
 * One sidebar row (or group, or fold) that can be dragged. The wrapper is always drawn, also on
 * the icon rail, so opening and closing the sidebar never remounts the rows (that would reset
 * the hover glass and the active pill).
 */
export function SortableNavRow({
  id,
  label,
  enabled,
  className,
  draggingClassName,
  gripClassName,
  gripIconClassName,
  children,
}: {
  id: string;
  label: string;
  /** False on the icon rail and while the list is not sortable: no grip, no gutter. */
  enabled: boolean;
  className?: (enabled: boolean) => string | undefined;
  draggingClassName?: string;
  gripClassName?: string;
  gripIconClassName?: string;
  children: ReactNode;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id,
    disabled: !enabled,
  });
  // No transform at rest: a transform on a row that hosts the sliding active pill would stop
  // the pill's spring (docs/context/notes/shell-ui.md).
  const style: CSSProperties | undefined = transform || transition ? { transform: CSS.Translate.toString(transform), transition } : undefined;
  return (
    <div
      ref={setNodeRef}
      style={enabled ? style : undefined}
      className={[className?.(enabled), isDragging ? draggingClassName : ''].filter(Boolean).join(' ') || undefined}
      data-nav-row={id}
      data-dragging={isDragging ? 'true' : undefined}
    >
      {children}
      {enabled ? (
        <button
          ref={setActivatorNodeRef}
          type="button"
          {...attributes}
          {...listeners}
          aria-label={`Move ${label}`}
          title={`Drag to move ${label}`}
          data-nav-grip=""
          className={gripClassName}
        >
          <GripVertical className={gripIconClassName} strokeWidth={1.6} aria-hidden />
        </button>
      ) : null}
    </div>
  );
}
