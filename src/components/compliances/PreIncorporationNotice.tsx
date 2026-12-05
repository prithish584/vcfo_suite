import { EmptyState } from '@/components/ui/empty-state';
import { cn } from '@/lib/utils';

/**
 * PRE-INCORPORATION NOTICE: the one line for "compliance opens after COI" (owner taste pass:
 * a centred "! Starts after incorporation"). Callers decide whether to show it, from `isIncorporated`.
 */

export interface PreIncorporationScope {
  audience: 'client' | 'staff';
  companyName?: string;
}

export function PreIncorporationNotice({
  scope: _scope,
  className,
}: {
  /** Kept for callers; the line is the same for every audience. */
  scope: PreIncorporationScope;
  className?: string;
}) {
  return (
    <EmptyState tone="notice" title="Starts after incorporation" className={cn('min-h-[72px] py-4', className)} />
  );
}

/**
 * Portfolio views keep their real instances; this is the optional one-liner
 * for "N engagements begin compliance after incorporation". Renders nothing
 * for zero so it never claims a count it does not have.
 */
export function PreIncorporationPortfolioNote({
  count,
  className,
}: {
  count: number;
  className?: string;
}) {
  if (count <= 0) return null;
  return (
    <p className={cn('text-[11.5px] text-ink-muted', className)}>
      {count === 1
        ? '1 engagement begins compliance after incorporation.'
        : `${count} engagements begin compliance after incorporation.`}
    </p>
  );
}
