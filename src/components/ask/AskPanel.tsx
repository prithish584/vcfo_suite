'use client';

import { useEffect, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
// `m`, not `motion`: the app runs framer-motion in strict LazyMotion mode.
import { AnimatePresence, m, useReducedMotion } from 'framer-motion';
import { useRouter } from 'next/navigation';
import { Maximize2, PanelRight, SquarePen, X } from 'lucide-react';
import { buttonVariants } from '@/components/ui/button-variants';
import { roleAskPath } from '@/lib/auth-routes';
import { cn } from '@/lib/utils';
import { ease } from '@/lib/shell/motion';
import { useApp } from '@/context/AppContext';
import { AskComposer } from './AskComposer';
import { AskHome } from './AskHome';
import { useAskOptional } from './ask-context';
import { AskThread } from './AskThread';
import { VisorBadge, VisorCharacter } from './Visor';
import './ask-avatar.css';
import { AskResizeHandles } from './AskResizeHandles';
import { useAskPanelPosition } from './use-ask-panel-position';
import { CopyButton } from './CopyButton';
import { copyChatText } from './copy-text';
import {
  setAskDockedWidth,
  useAskLayoutMode,
  useAskPanelDims,
  useAskPanelSize,
  type AskPanelSize,
} from './use-ask-layout';

const iconButton =
  'inline-flex h-8 w-8 items-center justify-center rounded-md text-ink-muted hover:bg-ink/[.06] hover:text-ink focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus-ring/25';

/**
 * Prototype AskButton head: 52px, the robot's head, the title in 15px weight 500. The controls
 * were reworked on 4 Dec 2026 because six unlabelled icons read as noise: a labelled "New chat"
 * button, one dock toggle (floating card or side panel), one full-screen button that opens the
 * Ask VCFO page, and Close.
 */
function Header({
  onClose,
  size,
  setSize,
  moveProps,
}: {
  onClose: () => void;
  size?: AskPanelSize;
  setSize?: (s: AskPanelSize) => void;
  /** Drag handlers that move the floating card by its header, like a window's title bar. */
  moveProps?: ReturnType<typeof useAskPanelPosition>['handlers'];
}) {
  const ask = useAskOptional()!;
  const { user } = useApp();
  const router = useRouter();
  const fullPage = roleAskPath(user?.role);
  const client = ask.shell === 'client';
  // Managers and leads read through their own scope, not the whole firm.
  const scoped = user?.role === 'manager' || user?.role === 'intern';
  const docked = size === 'side';
  return (
    <div className="flex-none border-b border-line-soft">
      {ask.preview && (
        <div className="flex items-center gap-2 bg-brand-soft px-4 py-1.5 text-[12.5px] font-medium text-brand-text">
          Client view · {ask.preview.companyName}
          <button type="button" className="ml-auto underline underline-offset-2" onClick={() => ask.setPreview(null)}>
            Exit preview
          </button>
        </div>
      )}
      <div
        {...moveProps}
        title={moveProps ? 'Drag to move. Double-click to put it back in the corner.' : undefined}
        className={cn('flex min-h-[52px] items-center gap-2.5 px-4', moveProps && 'cursor-move touch-none select-none')}
      >
        <VisorBadge size={32} />
        <h2 className="text-[15px] font-medium text-ink">Ask VCFO</h2>
        {/* The Small card has no room for the scope beside the robot and the buttons. */}
        <span className="min-w-0 flex-1 truncate text-[13px] text-ink-muted">
          {size === 'small' ? null : client ? 'Verified sources' : scoped ? 'Your clients' : 'Firm-wide'}
        </span>
        <div className="flex flex-none items-center gap-0.5">
          <button
            type="button"
            onClick={ask.reset}
            disabled={ask.thread.length === 0}
            title="Start a new chat"
            className={cn(buttonVariants({ variant: 'quiet', size: 'sm' }), 'mr-1 px-2')}
          >
            <SquarePen strokeWidth={1.6} aria-hidden />
            New chat
          </button>
          <CopyButton getText={copyChatText} label="Copy chat" className={iconButton} />
          {size && setSize ? (
            <button
              type="button"
              aria-pressed={docked}
              aria-label={docked ? 'Undock' : 'Dock to side'}
              title={docked ? 'Undock' : 'Dock to side'}
              onClick={() => setSize(docked ? 'small' : 'side')}
              className={cn(iconButton, docked && 'bg-brand-soft text-brand-text hover:bg-brand-soft hover:text-brand-text')}
            >
              <PanelRight className="h-4 w-4" strokeWidth={1.6} />
            </button>
          ) : null}
          {fullPage ? (
            <button
              type="button"
              aria-label="Full screen"
              title="Full screen"
              className={iconButton}
              onClick={() => {
                onClose();
                router.push(fullPage);
              }}
            >
              <Maximize2 className="h-4 w-4" strokeWidth={1.6} />
            </button>
          ) : null}
          <button type="button" onClick={onClose} aria-label="Close Ask VCFO" title="Close" className={iconButton}>
            <X className="h-4 w-4" strokeWidth={1.6} />
          </button>
        </div>
      </div>
    </div>
  );
}

function Body({ compactHome }: { compactHome: boolean }) {
  const ask = useAskOptional()!;
  return (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {ask.thread.length === 0 ? <AskHome /> : <AskThread />}
      </div>
      <div className="flex-none space-y-2 border-t border-line-soft p-3">
        {ask.thread.length > 0 && compactHome && <AskHome compact />}
        <AskComposer />
      </div>
    </>
  );
}

/**
 * The panel (§7.3, VCFO Spectrum F-299): from 640 px a floating card with 6 px corners and the
 * dialog shadow, with no scrim, either as a 380 x 560 card at the bottom right or docked as a
 * full-height side panel 440 px wide at the right edge (owner item F3; the head's dock button
 * switches between them, and its full-screen button opens the Ask VCFO page). Under 640 px it fills the screen as a dialog with a focus trap.
 * From 640 px both layouts can be resized by their free edges (AskResizeHandles); the size is
 * kept per user, and the docked panel's width pushes the page by the same amount. The floating card
 * also moves: drag its header anywhere in the window (useAskPanelPosition).
 * It hides while the full Ask VCFO page is on screen.
 */
export function AskPanel() {
  const ask = useAskOptional();
  const mode = useAskLayoutMode();
  const reduceMotion = useReducedMotion();
  const { user } = useApp();
  const [size, setSize] = useAskPanelSize(user?.id);
  const dims = useAskPanelDims(user?.id);
  const [resizing, setResizing] = useState(false);
  const place = useAskPanelPosition(user?.id, dims.float.width, dims.float.height);
  const panelRef = useRef<HTMLElement>(null);
  const open = Boolean(ask?.open) && !ask?.pageOpen;
  const close = () => ask?.setOpen(false);
  const side = size === 'side';

  // The docked panel tells the shell how wide it is, so the page makes room beside it.
  const docked = Boolean(ask?.enabled) && open && side && mode === 'float';
  useEffect(() => {
    setAskDockedWidth(docked ? dims.sideWidth : 0);
  }, [docked, dims.sideWidth]);
  useEffect(() => () => setAskDockedWidth(0), []);

  // Esc closes the floating card; the phone dialog gets it from Radix.
  useEffect(() => {
    if (!open || mode === 'sheet') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) ask?.setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, mode, ask]);

  useEffect(() => {
    if (open && mode !== 'sheet') {
      panelRef.current?.querySelector<HTMLTextAreaElement>('#ask-composer')?.focus();
    }
  }, [open, mode]);

  if (!ask?.enabled) return null;

  if (mode === 'sheet') {
    return (
      <Dialog.Root open={open} onOpenChange={ask.setOpen}>
        <Dialog.Portal>
          <Dialog.Content
            id="ask-panel"
            aria-describedby={undefined}
            className="fixed inset-0 z-50 flex flex-col bg-surface-raised focus:outline-none"
          >
            <Dialog.Title className="sr-only">Ask VCFO</Dialog.Title>
            <Header onClose={close} />
            <Body compactHome />
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    );
  }

  return (
    <AnimatePresence>
      {open && (
        <m.aside
          key="ask-panel"
          id="ask-panel"
          ref={panelRef}
          role="complementary"
          aria-label="Ask VCFO"
          data-size={size}
          data-ask-resizing={resizing || place.moving ? '' : undefined}
          className={cn(
            'ask-vpv-scope fixed z-50 flex flex-col border border-line bg-surface-raised shadow-dialog',
            side ? 'inset-y-0 right-0 overflow-hidden border-y-0 border-r-0' : 'rounded-md',
            ask.busy && 'ask-think',
          )}
          style={side ? { width: dims.sideWidth } : { width: dims.float.width, height: dims.float.height, right: place.pos.right, bottom: place.pos.bottom }}
          initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 12 }}
          animate={reduceMotion ? { opacity: 1 } : { opacity: 1, y: 0 }}
          exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 12 }}
          transition={{ duration: reduceMotion ? 0.1 : 0.16, ease }}
        >
          {side ? (
            <AskResizeHandles
              layout="side"
              width={dims.sideWidth}
              height={0}
              bounds={dims.sideBounds}
              onResize={(w) => dims.setSide(w, false)}
              onCommit={dims.commit}
              onReset={dims.resetSide}
              onDragging={setResizing}
            />
          ) : (
            <AskResizeHandles
              layout="float"
              width={dims.float.width}
              height={dims.float.height}
              bounds={dims.floatBounds}
              onResize={(w, h) => dims.setFloat(w, h, false)}
              onCommit={dims.commit}
              onReset={dims.resetFloat}
              onDragging={setResizing}
            />
          )}
          {/* The robot peeks over the card's top edge once per open (not on the full-height side panel). */}
          {!side ? (
            <span className="ask-pk" aria-hidden="true">
              <VisorCharacter variant="peek" />
            </span>
          ) : null}
          <div className={cn('flex min-h-0 flex-1 flex-col overflow-hidden', !side && 'rounded-md')}>
            <Header onClose={close} size={size} setSize={setSize} moveProps={side ? undefined : place.handlers} />
            <Body compactHome />
          </div>
        </m.aside>
      )}
    </AnimatePresence>
  );
}
