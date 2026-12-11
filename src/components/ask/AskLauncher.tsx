'use client';

import { useEffect } from 'react';
import { MessageCircleQuestion } from 'lucide-react';
import { isAskShortcut } from '@/lib/ask/shortcut';
import { cn } from '@/lib/utils';
import { useAskOptional } from './ask-context';

/** True when the person is typing, so "/" stays a character. */
function isTyping(t: EventTarget | null) {
  const el = t as HTMLElement | null;
  return !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
}

/**
 * "Ask VCFO" + ⌘J / Ctrl+J toggle (U4); "/" opens the pop-up too. Renders nothing without
 * Ask VCFO. `variant="sidebar"` is the link at the bottom of the navy rail that opens the full
 * Ask VCFO page; the pop-up opens from the robot (`AskAvatarLauncher`) and the keys. Mount the
 * shortcut once per page: pass `withShortcut={false}` on every copy but one.
 */
export function AskLauncher({
  variant = 'top',
  withShortcut = true,
}: {
  variant?: 'top' | 'keys';
  withShortcut?: boolean;
} = {}) {
  const ask = useAskOptional();
  const enabled = Boolean(ask?.enabled);
  const toggle = ask?.toggle;
  const isOpen = Boolean(ask?.open);

  useEffect(() => {
    if (!enabled || !toggle || !withShortcut) return;
    const onKey = (e: KeyboardEvent) => {
      if (isAskShortcut(e)) {
        e.preventDefault();
        toggle();
        return;
      }
      if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !isOpen && !isTyping(e.target)) {
        e.preventDefault();
        toggle();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled, toggle, withShortcut, isOpen]);

  if (!ask || !enabled) return null;
  // The shell mounts the keys only: the corner robot and its "Ask VCFO" pill are the one launcher.
  if (variant === 'keys') return null;
  return (
    <button
      type="button"
      onClick={ask.toggle}
      aria-expanded={ask.open}
      aria-controls="ask-panel"
      aria-keyshortcuts="Meta+J Control+J"
      title="Ask VCFO (⌘J / Ctrl+J)"
      className={cn(
        'inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md px-2 text-[13px] text-ink-2 transition-colors hover:bg-ink/[.06] hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring/40',
        ask.open && 'bg-brand-soft text-ink',
      )}
    >
      <MessageCircleQuestion className="h-4 w-4" strokeWidth={1.6} aria-hidden />
      <span className="hidden sm:inline">Ask VCFO</span>
      <span className="sr-only sm:hidden">Ask VCFO</span>
    </button>
  );
}
