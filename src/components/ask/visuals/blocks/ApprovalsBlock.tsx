import type { BlockOf } from '@/data/ask/blocks';
import { Tag } from '@/components/ui/spectrum-chip';
import { BLOCK_FRAME, BlockTitle, OpenLink } from './shared';

/** Things waiting for a person's approval. A row only opens the item; nothing is approved here. */
export function ApprovalsBlock({ block }: { block: BlockOf<'approvals'> }) {
  return (
    <section>
      <BlockTitle aside={`${block.items.length} waiting`}>Approvals</BlockTitle>
      <ul className={`${BLOCK_FRAME} divide-y divide-line`}>
        {block.items.map((item) => (
          <li key={item.id} className="flex flex-wrap items-center gap-x-2 gap-y-1.5 px-3 py-2">
            <div className="min-w-0 flex-1 basis-[180px]">
              <Tag>{item.kind}</Tag>
              <p className="mt-1 text-[13px] font-medium leading-snug text-ink">{item.title}</p>
              {item.sub ? <p className="text-[12px] leading-snug text-ink-muted">{item.sub}</p> : null}
            </div>
            {item.href ? (
              <OpenLink href={item.href} label={`Open ${item.title}`}>
                Open
              </OpenLink>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
