'use client';

import { useRef } from 'react';
import { cn } from '@/lib/utils';
import { useApp } from '@/context/AppContext';
import { useAskOptional } from './ask-context';
import { useAvatarYield } from './use-avatar-yield';
import { useAskLauncherPosition } from './use-ask-launcher-position';
import { VisorCharacter } from './Visor';
import './ask-avatar.css';

/**
 * The Ask VCFO robot in the bottom-right corner of the staff shell (owner decision 2 Nov 2026,
 * the client portal v7 prototype's launcher). The robot grips the bottom edge and plays the
 * owner's 20.5 s loop; clicking it, or the "Ask VCFO" pill beside it, opens the pop-up chat
 * (`AskPanel`). It ducks while the page scrolls, while the chat is open, or when it would cover
 * a control. It hides on the full Ask VCFO page and on phones, which have the tab bar's Ask tab.
 *
 * The pill can be dragged (owner request, 14 Dec 2026): it snaps to the left or right edge, at
 * any height, and keeps its place per user (`use-ask-launcher-position.ts`). Lifted off the
 * bottom edge, only the pill shows. While a side drawer is open on the right, a right-hand
 * launcher moves to the drawer's left edge (`--ask-dodge-right`, set by `CpSidePanel`).
 */
export function AskAvatarLauncher() {
  const ask = useAskOptional();
  const { user } = useApp();
  const launchRef = useRef<HTMLDivElement>(null);
  const open = Boolean(ask?.open);
  const { yieldOn } = useAvatarYield(launchRef, open);
  const place = useAskLauncherPosition(user?.id, launchRef);
  if (!ask?.enabled || ask.pageOpen) return null;

  const lifted = place.pos.lift > 0 || place.dragging;
  return (
    <div
      id="ask-avatar"
      ref={launchRef}
      data-side={place.pos.side}
      /* It floats over the page, so it would print on top of whatever sits under it. */
      data-print="hide"
      className={cn('ask-vpv-scope ask-avatar', (yieldOn || lifted) && 'yield', open && 'open', place.dragging && 'dragging')}
      style={{
        bottom: place.pos.lift,
        transform: place.offset ? `translate3d(${place.offset.x}px, ${place.offset.y}px, 0)` : undefined,
      }}
    >
      {/* The robot is a second, mouse-only way in; the pill beside it is the keyboard control. */}
      <span className="vpl-char" aria-hidden="true" onClick={ask.toggle}>
        <span className="vpl-lift">
          <VisorCharacter variant="loop" />
        </span>
      </span>
      <button
        type="button"
        {...place.handlers}
        onClick={place.guardClick(ask.toggle)}
        aria-expanded={open}
        aria-controls="ask-panel"
        aria-label={open ? 'Close Ask VCFO chat' : 'Open Ask VCFO chat'}
        aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown Alt+ArrowLeft Alt+ArrowRight Alt+Home"
        title="Drag to move it. Alt+Home puts it back."
        className={cn(
          'ask-av-pill inline-flex h-9 flex-none touch-none select-none items-center gap-[7px] rounded-md bg-side px-3.5 text-[13px] font-medium text-side-ink shadow-dialog transition-colors hover:bg-side-hover focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus-ring/40',
          place.dragging ? 'cursor-grabbing' : 'cursor-grab',
          open && 'invisible',
        )}
      >
        <i className="ask-av-dot" aria-hidden="true" />
        Ask VCFO
      </button>
    </div>
  );
}
