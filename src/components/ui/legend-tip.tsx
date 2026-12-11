'use client';

import type { ReactNode } from 'react';
import { Info } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

/**
 * A small (i) icon for a table column head. The colour legend of the column shows in a tooltip
 * on hover or focus, so no legend line sits under the table (owner review, 11 Dec 2026).
 */
export function LegendTip({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <TooltipProvider delayDuration={150}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label={label}
            onClick={(e) => e.stopPropagation()}
            className={cn('ml-1 inline-grid h-4 w-4 flex-none cursor-help place-items-center rounded-full align-middle text-ink-muted hover:text-brand-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring', className)}
          >
            <Info className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden />
          </button>
        </TooltipTrigger>
        <TooltipContent side="top" className="px-3 py-2 text-[12.5px] normal-case tracking-normal">
          {children}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
