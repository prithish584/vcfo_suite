import { ChevronRight } from 'lucide-react';
import type { BlockOf, BlockTone } from '@/data/ask/blocks';
import { Chip } from '@/components/ui/spectrum-chip';
import { BLOCK_FRAME, BlockRow, BlockTitle, chipTone } from './shared';

/** The word a deadline's tone stands for. A neutral deadline has no chip. */
const WORD: Partial<Record<BlockTone, string>> = { ok: 'Done', warn: 'Due soon', bad: 'Overdue', prog: 'In progress' };

/** Due dates as hairline rows: the date leads, the filing follows, and a chip says how urgent it is. */
export function DeadlinesBlock({ block }: { block: BlockOf<'deadlines'> }) {
  return (
    <section>
      <BlockTitle>{block.title ?? 'Deadlines'}</BlockTitle>
      <ul className={`${BLOCK_FRAME} divide-y divide-line`}>
        {block.items.map((item, i) => {
          const word = item.tone ? WORD[item.tone] : undefined;
          return (
            <li key={`${i}-${item.label}`}>
              <BlockRow href={item.href}>
                <span className="min-w-0 flex-1">
                  <span className="block text-[12px] font-medium tabular-nums text-ink-2">{item.date}</span>
                  <span className="block truncate text-[13px] font-medium text-ink">{item.label}</span>
                  {item.sub ? <span className="block truncate text-[12px] text-ink-muted">{item.sub}</span> : null}
                </span>
                {word ? (
                  <Chip tone={chipTone(item.tone)} fixed raw>
                    {word}
                  </Chip>
                ) : null}
                {item.href ? <ChevronRight className="h-3.5 w-3.5 flex-none text-ink-muted" aria-hidden /> : null}
              </BlockRow>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
