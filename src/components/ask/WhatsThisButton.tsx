'use client';

import { HelpCircle } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useAskOptional } from './ask-context';

/**
 * "What's this?" (F1): opens Ask VCFO with the step / field / compliance item
 * as context in the client shell.
 *
 * Staff screens (lead, manager, admin) have no client Ask conversation, so there
 * the button renders only when the screen passes `onOpen`, and a click calls it.
 * The staff screen opens its own "What's this?" panel about the step
 * (`src/views/client-record/StepAboutPanel.tsx`). `variant` picks the staff look:
 * the 12px accent link on a step row or the outline button on the step head.
 */
export function WhatsThisButton({
  kind,
  refId,
  label,
  compact = false,
  className,
  feature,
  onOpen,
  variant = 'link',
}: {
  kind: 'step' | 'field' | 'compliance' | 'document';
  refId: string;
  label: string;
  compact?: boolean;
  className?: string;
  /** Phase 9 feature this placement belongs to; hidden unless its flag is on. */
  feature?: 'C2' | 'C5';
  /** Staff screens: open the screen's own "What's this?" panel. */
  onOpen?: () => void;
  /** Staff look: `link` (12px accent text) or `outline` (a small outline button). */
  variant?: 'link' | 'outline';
}) {
  const ask = useAskOptional();
  const clientShell = Boolean(ask?.enabled && ask.shell === 'client' && !ask.preview);
  if (!clientShell && onOpen) {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onOpen();
        }}
        aria-label={`What's this: ${label}`}
        title="What's this step?"
        className={cn(
          // Staff see a question-mark icon, not the words (owner, 10 Nov; ? instead of the eye, 4 Dec).
          variant === 'outline'
            ? 'inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border-1.5 border-line bg-surface-raised text-ink hover:bg-surface-sunken'
            : 'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-ink hover:bg-surface-sunken',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring/40',
          className,
        )}
      >
        <HelpCircle className="h-4 w-4" aria-hidden />
      </button>
    );
  }
  if (!ask || !clientShell) return null;
  if (feature && !ask.features[feature]) return null;
  return (
    <button
      type="button"
      onClick={(e) => {
        // Often sits inside a clickable row or node.
        e.preventDefault();
        e.stopPropagation();
        ask.setOpen(true);
        void ask.ask({ context: { kind, ref: refId, label } });
      }}
      aria-label={`What's this: ${label}`}
      title="What's this?"
      className={cn(
        // A black question mark only, no words (owner, 4 Dec 2026; black, not red, 14 Dec 2026).
        'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-ink hover:bg-surface-sunken focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring/40',
        className,
      )}
    >
      <HelpCircle className="h-4 w-4" aria-hidden />
    </button>
  );
}
