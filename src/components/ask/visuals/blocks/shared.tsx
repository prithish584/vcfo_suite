import Link from 'next/link';
import type { ReactNode } from 'react';
import type { BlockTone } from '@/data/ask/blocks';
import type { ChipTone } from '@/components/ui/spectrum-chip';
import type { StepState, StepTone } from '@/components/ui/step-track';
import { buttonVariants } from '@/components/ui/button-variants';
import { cn } from '@/lib/utils';

/* Shared parts of the answer blocks. The blocks sit inside the answer card, so a block is a plain
   framed group with hairline rows, never a second card with its own shadow. */

/** The frame every block with rows uses: the same 1px line and 6px corners as the other visuals. */
export const BLOCK_FRAME = 'overflow-hidden rounded-md border border-line bg-surface-raised';

/** The focus ring of the existing Ask visuals (ProjectRows). */
export const BLOCK_FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring/40';

/** A block tone is a chip tone of the same name. */
export function chipTone(tone: BlockTone | undefined): ChipTone | undefined {
  return tone;
}

const DOT: Record<BlockTone, string> = {
  ok: 'bg-positive-mid',
  warn: 'bg-warning-mid',
  bad: 'bg-danger-mid',
  prog: 'bg-brand',
  idle: 'bg-upcoming-mid',
};
const TONE_WORD: Record<BlockTone, string> = {
  ok: 'Good',
  warn: 'Needs attention',
  bad: 'Problem',
  prog: 'In progress',
  idle: 'Neutral',
};

/** A 7px status square, as in the chip, with its meaning as a word for people who do not see colour. */
export function ToneDot({ tone, className }: { tone: BlockTone; className?: string }) {
  return (
    <span className={cn('inline-flex flex-none items-center', className)}>
      <i className={cn('h-[7px] w-[7px] rounded-[2px]', DOT[tone])} aria-hidden />
      <span className="sr-only">{TONE_WORD[tone]}: </span>
    </span>
  );
}

/** The small grey title above a block, the same style as the other headings of the answer card. */
export function BlockTitle({ children, aside }: { children?: ReactNode; aside?: ReactNode }) {
  if (!children && !aside) return null;
  return (
    <div className="mb-1.5 flex items-baseline justify-between gap-2">
      {children ? <h4 className="min-w-0 truncate text-[12px] font-medium text-ink-muted">{children}</h4> : <span />}
      {aside ? <span className="flex-none text-[12px] tabular-nums text-ink-muted">{aside}</span> : null}
    </div>
  );
}

/** A small secondary button that is a link to an in-app page. */
export function OpenLink({ href, children, label }: { href: string; children: ReactNode; label?: string }) {
  return (
    <Link href={href} aria-label={label} className={cn(buttonVariants({ variant: 'secondary', size: 'sm' }), 'flex-none')}>
      {children}
    </Link>
  );
}

/** One hairline row. With `href` the whole row is a link; without it the row is plain text. */
export function BlockRow({ href, className, children }: { href?: string; className?: string; children: ReactNode }) {
  const cls = cn('flex min-h-[44px] items-center gap-2 px-3 py-2', className);
  if (!href) return <div className={cls}>{children}</div>;
  return (
    <Link href={href} className={cn(cls, 'hover:bg-surface-sunken', BLOCK_FOCUS)}>
      {children}
    </Link>
  );
}

/** The step mark for a block step. A missing item is drawn as a live mark in the danger tone. */
export function stepMark(state: 'done' | 'now' | 'next' | 'missing'): { state: StepState; tone: StepTone; word: string } {
  if (state === 'done') return { state: 'done', tone: 'prog', word: 'Done' };
  if (state === 'now') return { state: 'now', tone: 'prog', word: 'In progress' };
  if (state === 'missing') return { state: 'now', tone: 'bad', word: 'Missing' };
  return { state: 'next', tone: 'prog', word: 'Not started' };
}
