'use client';

import { CopyButton } from './CopyButton';
import { VisorBadge } from './Visor';

/**
 * The person's own message (owner item F1 and F2, 30 Oct 2026): a soft brand fill with ink text,
 * so it reads the same in light and dark, and the person's initials beside it.
 * The page's selection colour is the same soft brand as this fill, so a drag over the message
 * showed no highlight and looked as if it could not be selected (owner report, 13 Dec 2026); the
 * bubble selects in solid brand instead. The copy icon and the initials stay out of a selection.
 */
export function AskUserBubble({ text, initials }: { text: string; initials?: string | null }) {
  return (
    <div data-copy-role="You" className="group flex items-start justify-end gap-2">
      <CopyButton
        getText={() => text}
        label="Copy message"
        className="mt-1.5 grid h-6 w-6 flex-none select-none place-items-center rounded text-ink-muted opacity-60 transition-opacity hover:bg-hover hover:text-ink hover:opacity-100 focus-visible:opacity-100 group-hover:opacity-100"
      />
      <p className="max-w-[85%] select-text whitespace-pre-wrap rounded-md bg-brand-soft px-3 py-2 text-[13px] text-ink selection:bg-brand selection:text-on-brand">{text}</p>
      <span
        aria-hidden
        className="grid h-7 w-7 flex-none select-none place-items-center rounded-full border border-line bg-surface-sunken text-[11px] font-medium text-ink-2"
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
