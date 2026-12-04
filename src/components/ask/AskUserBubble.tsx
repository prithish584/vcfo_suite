'use client';

import { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { VisorBadge } from './Visor';

/**
 * The person's own message (owner item F1 and F2, 30 Oct 2026): a soft brand fill with ink text,
 * so it reads the same in light and dark, and the person's initials beside it.
 */
export function AskUserBubble({ text, initials }: { text: string; initials?: string | null }) {
  return (
    <div className="group flex items-start justify-end gap-2">
      <CopyMessage text={text} />
      <p className="max-w-[85%] select-text whitespace-pre-wrap rounded-md bg-brand-soft px-3 py-2 text-[13px] text-ink">{text}</p>
      <span
        aria-hidden
        className="grid h-7 w-7 flex-none place-items-center rounded-full border border-line bg-surface-sunken text-[11px] font-medium text-ink-2"
      >
        {(initials || '').slice(0, 2) || '·'}
      </span>
    </div>
  );
}

/** The Ask VCFO robot beside each answer (owner item F2; the robot replaced the mark on 2 Nov 2026). */
export function AskAvatar() {
  return <VisorBadge size={28} />;
}

/** Copies the person's own message, shown when the bubble is hovered or focused. */
function CopyMessage({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setDone(true);
      setTimeout(() => setDone(false), 1500);
    } catch {
      // The browser refused the clipboard; the text can still be selected by hand.
    }
  };
  return (
    <button
      type="button"
      onClick={copy}
      aria-label={done ? 'Copied' : 'Copy message'}
      title={done ? 'Copied' : 'Copy message'}
      className="mt-1.5 grid h-6 w-6 flex-none place-items-center rounded text-ink-muted opacity-0 transition-opacity hover:bg-hover hover:text-ink focus-visible:opacity-100 group-hover:opacity-100"
    >
      {done ? <Check size={14} /> : <Copy size={14} />}
    </button>
  );
}
