'use client';

import { TriangleAlert } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';

/**
 * A small warning triangle that carries a message in a tooltip, in place of a banner. With
 * `actionLabel` and `onAction` it is also the way to the fix (the action label is named in the
 * tooltip and the aria-label); without them it is just a focusable marker.
 */
export function WarnNote({
  message,
  actionLabel,
  onAction,
}: {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <Tooltip delayDuration={150}>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={actionLabel ? `${message} ${actionLabel}` : message}
          onClick={onAction}
          className="inline-flex size-5 items-center justify-center rounded text-warning transition-colors hover:bg-surface-sunken focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring/40"
        >
          <TriangleAlert className="size-4" strokeWidth={1.8} aria-hidden="true" />
        </button>
      </TooltipTrigger>
      <TooltipContent side="top" className="max-w-xs px-2 py-1 text-xs">
        {message}
        {actionLabel ? <> <span className="font-medium">{actionLabel}</span></> : null}
      </TooltipContent>
    </Tooltip>
  );
}
