import type { BlockOf } from '@/data/ask/blocks';
import { ToneDot } from './shared';

/** Headline numbers. Each number sits in its own tile; the tiles fill the row at any width. */
export function KpisBlock({ block }: { block: BlockOf<'kpis'> }) {
  return (
    <dl className="grid grid-cols-[repeat(auto-fit,minmax(128px,1fr))] gap-2">
      {block.items.map((item, i) => (
        <div key={`${i}-${item.label}`} className="min-w-0 rounded-md border border-line bg-surface-raised px-3 py-2">
          <dt className="flex items-center gap-1.5 text-[12px] text-ink-muted">
            {item.tone ? <ToneDot tone={item.tone} /> : null}
            <span className="min-w-0 truncate">{item.label}</span>
          </dt>
          <dd className="mt-0.5 break-words text-[20px] font-semibold leading-tight tabular-nums text-ink">{item.value}</dd>
          {item.sub ? <dd className="mt-0.5 text-[12px] leading-snug text-ink-muted">{item.sub}</dd> : null}
        </div>
      ))}
    </dl>
  );
}
