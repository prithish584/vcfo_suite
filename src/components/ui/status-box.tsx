import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * One status sign for every list (owner rule P26): a small checkbox instead of a status word.
 * Grey = not due yet, amber = due today or soon, red = overdue, green with a tick = done.
 * The word stays for screen readers and in the tooltip.
 */
export type StatusBoxState = 'todo' | 'soon' | 'overdue' | 'done';

const BOX: Record<StatusBoxState, string> = {
  todo: 'border-line-strong',
  soon: 'border-warning',
  overdue: 'border-danger',
  done: 'border-positive bg-positive text-surface-raised',
};

const WORD: Record<StatusBoxState, string> = {
  todo: 'Not due yet',
  soon: 'Due soon',
  overdue: 'Overdue',
  done: 'Done',
};

export function StatusBox({
  state,
  label,
  className,
}: {
  state: StatusBoxState;
  /** The words a screen reader and the tooltip use; the state's own word when absent. */
  label?: string;
  className?: string;
}) {
  const word = label ?? WORD[state];
  return (
    <span
      role="img"
      aria-label={word}
      title={word}
      className={cn(
        'inline-grid h-3.5 w-3.5 flex-none place-items-center rounded-[3px] border-[1.5px]',
        BOX[state],
        className,
      )}
    >
      {state === 'done' ? <Check className="h-2.5 w-2.5" strokeWidth={3} aria-hidden /> : null}
    </span>
  );
}
