import { cn } from '@/lib/utils';

/**
 * The "working" line Ask VCFO shows while it fetches or thinks: a pulsing brand square and what it
 * is doing now. Shared with the card agent panel (owner, 17 Dec 2026: "while it is fetching I want
 * the animation here too, like the other chatbot").
 */
export function AskWorkingLine({ children, className }: { children?: React.ReactNode; className?: string }) {
  return (
    <p className={cn('flex items-center gap-2 rounded-md bg-surface-sunken px-3 py-2 text-[12.5px] font-medium text-ink', className)}>
      <span className="h-1.5 w-1.5 flex-none animate-pulse rounded-[2px] bg-brand" aria-hidden />
      {children ?? 'Working…'}
    </p>
  );
}
