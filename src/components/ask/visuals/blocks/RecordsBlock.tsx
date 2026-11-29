import { ChevronRight } from 'lucide-react';
import type { BlockOf } from '@/data/ask/blocks';
import { Chip } from '@/components/ui/spectrum-chip';
import { BLOCK_FRAME, BlockRow, BlockTitle, chipTone } from './shared';

/** Projects, tasks, filings or invoices as hairline rows. A row with a link opens the record. */
export function RecordsBlock({ block }: { block: BlockOf<'records'> }) {
  const more = block.total !== undefined && block.total > block.items.length;
  return (
    <section>
      <BlockTitle aside={more ? `Showing ${block.items.length} of ${block.total}` : undefined}>{block.title}</BlockTitle>
      <ul className={`${BLOCK_FRAME} divide-y divide-line`}>
        {block.items.map((item) => (
          <li key={item.id}>
            <BlockRow href={item.href}>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-medium text-ink">{item.title}</span>
                {item.sub ? <span className="block truncate text-[12px] text-ink-muted">{item.sub}</span> : null}
                {item.due ? <span className="block truncate text-[12px] tabular-nums text-ink-2">Due {item.due}</span> : null}
              </span>
              {item.status ? (
                <Chip tone={chipTone(item.tone)} fixed note={false}>
                  {item.status}
                </Chip>
              ) : null}
              {item.href ? <ChevronRight className="h-3.5 w-3.5 flex-none text-ink-muted" aria-hidden /> : null}
            </BlockRow>
          </li>
        ))}
      </ul>
    </section>
  );
}
