/**
 * Class names shared by the two clients × columns matrices (`FilingsMatrix` and
 * `ComplianceMatrix`): the 40 × 24 px cell in its five states, the column heads and the cells.
 * The client cell and the legend footer are in `matrix-parts.tsx`.
 */

type MatrixTone = 'filed' | 'soon' | 'late' | 'upcoming' | 'na';

/** Cell fill and text per state; "na" is the empty outlined box. */
export const MATRIX_CELL: Record<MatrixTone, string> = {
  filed: 'bg-positive-soft text-positive',
  soon: 'bg-warning-soft text-warning',
  late: 'bg-danger-soft text-danger',
  upcoming: 'bg-surface-sunken text-ink-2',
  na: 'border-1.5 border-line',
};

/** The 40 × 24 px cell box (add `MATRIX_CELL[state]`). */
export const MATRIX_BOX = 'mx-auto grid h-6 w-10 place-items-center rounded-sm font-medium tabular-nums';

/** The Client column head. */
export const MATRIX_TH_CLIENT =
  'h-9 border-b-1.5 border-line pl-4 pr-3 text-left md:pl-5 text-[11.5px] font-medium uppercase tracking-[.07em] text-ink-muted';

/** A data column head (the caller sets its width). */
export const MATRIX_TH =
  'h-9 whitespace-nowrap border-b-1.5 border-line px-1 text-center text-[11.5px] font-medium uppercase tracking-[.07em] text-ink-muted';

/** A data cell. */
export const MATRIX_TD = 'border-b border-line-soft px-1 text-center';
