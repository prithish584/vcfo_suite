import { ClientDot } from '@/components/staff/today/today-parts';
import { shortCompany } from '@/components/super/parts/super-text';
import { cn } from '@/lib/utils';

/**
 * Shared pieces of the two clients × columns matrices: `FilingsMatrix` (one column per form) and
 * `ComplianceMatrix` (one column per compliance area). Both draw the same 40 × 24 px cell, the same
 * column heads, the same client cell and the same footer with the count and the legend (the class
 * names are in `matrix-classes.ts`).
 */

const LEGEND = [
  ['Filed', 'bg-positive-mid'],
  ['Due soon', 'bg-warning-mid'],
  ['Overdue', 'bg-danger-mid'],
  ['Upcoming', 'bg-upcoming-mid'],
  ['Not applicable', 'border-1.5 border-line-strong'],
] as const;

/** The client cell: the colour dot and the short name. */
export function MatrixClientCell({ name }: { name: string }) {
  return (
    <td className="h-11 border-b border-line-soft pl-4 pr-3 md:pl-5">
      <span className="flex min-w-0 items-center gap-2">
        <ClientDot name={name} />
        <span className="truncate text-[14px] font-medium text-ink">{shortCompany(name)}</span>
      </span>
    </td>
  );
}

/** The footer: "1–n of n" and the five-state legend. */
export function MatrixLegend({ count }: { count: number }) {
  return (
    <footer className="flex flex-wrap items-center gap-3 px-4 py-2 text-[13px] text-ink-muted md:px-5">
      <span className="tabular-nums">{count ? `1–${count} of ${count}` : ''}</span>
      <span className="hidden flex-wrap items-center gap-3 md:flex">
        {LEGEND.map(([label, dot]) => (
          <span key={label} className="flex items-center gap-1.5">
            <i className={cn('h-2 w-2 rounded-[2px]', dot)} aria-hidden />
            {label}
          </span>
        ))}
      </span>
    </footer>
  );
}
