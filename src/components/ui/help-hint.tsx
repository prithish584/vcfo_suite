'use client';

import { CircleHelp } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';

/**
 * A small "?" that carries a one-line helper (how to drag, zoom or click a canvas) in a hover
 * tooltip, in place of a caption that sits on the page all the time. The text is also the
 * button's accessible name, so it is read by a screen reader and shown on keyboard focus.
 */
export function HelpHint({ text, className }: { text: string; className?: string }) {
  return (
    <TooltipProvider delayDuration={150}>
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={text}
          className={cn(
            'inline-grid size-6 flex-none cursor-help place-items-center rounded text-ink-muted transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring/40',
            className,
          )}
        >
          <CircleHelp className="size-4" strokeWidth={1.8} aria-hidden="true" />
        </button>
      </TooltipTrigger>
      <TooltipContent side="top" className="max-w-xs px-2 py-1 text-xs">
        {text}
      </TooltipContent>
    </Tooltip>
    </TooltipProvider>
  );
}
