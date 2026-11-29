import type { BlockOf } from '@/data/ask/blocks';
import { Tag } from '@/components/ui/spectrum-chip';
import { BLOCK_FRAME } from './shared';

/** A call the firm or the client has to make. The block lays out the points; it has no button. */
export function DecisionBlock({ block }: { block: BlockOf<'decision'> }) {
  return (
    <section className={`${BLOCK_FRAME} px-3 py-2.5`}>
      <Tag tone="warn">Decision needed</Tag>
      <h4 className="mt-2 text-[14px] font-medium leading-snug text-ink">{block.title}</h4>
      <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[13px] leading-relaxed text-ink-2 marker:text-ink-muted">
        {block.points.map((point, i) => (
          <li key={i}>{point}</li>
        ))}
      </ul>
    </section>
  );
}
