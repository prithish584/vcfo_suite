import type { BlockOf } from '@/data/ask/blocks';
import { FileBadge } from '@/components/ui/file-badge';
import { Chip } from '@/components/ui/spectrum-chip';
import { StepMark } from '@/components/ui/step-track';
import { BLOCK_FRAME, BlockTitle, stepMark } from './shared';

/** Documents or steps with a mark for each state. A missing item also says "Missing" in a chip. */
export function ChecklistBlock({ block }: { block: BlockOf<'checklist'> }) {
  const done = block.items.filter((item) => item.state === 'done').length;
  return (
    <section>
      <BlockTitle aside={`${done} of ${block.items.length} done`}>{block.title ?? 'Checklist'}</BlockTitle>
      <ul className={`${BLOCK_FRAME} divide-y divide-line`}>
        {block.items.map((item, i) => {
          const mark = stepMark(item.state);
          return (
            <li key={`${i}-${item.label}`} className="flex items-start gap-2.5 px-3 py-2">
              <StepMark state={mark.state} tone={mark.tone} size={20} label={mark.word} className="mt-px" />
              <div className="min-w-0 flex-1">
                <p className="text-[13px] leading-snug text-ink">{item.label}</p>
                {item.note ? <p className="mt-0.5 text-[12px] leading-snug text-ink-muted">{item.note}</p> : null}
                {item.file ? (
                  <p className="mt-1 flex min-w-0 items-center gap-1.5 text-[12px] text-ink-2">
                    <FileBadge name={item.file} />
                    <span className="min-w-0 truncate">{item.file}</span>
                  </p>
                ) : null}
              </div>
              {item.state === 'missing' ? (
                <Chip tone="bad" raw fixed aria-hidden>
                  Missing
                </Chip>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
