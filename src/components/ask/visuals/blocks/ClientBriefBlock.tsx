import type { BlockOf } from '@/data/ask/blocks';
import { Chip } from '@/components/ui/spectrum-chip';
import { BLOCK_FRAME, OpenLink, chipTone } from './shared';

/** One client at a glance: the status, the next step, the key facts and what is still open. */
export function ClientBriefBlock({ block }: { block: BlockOf<'clientBrief'> }) {
  return (
    <section className={`${BLOCK_FRAME} divide-y divide-line`} aria-label={block.company}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5 px-3 py-2.5">
        <h4 className="min-w-0 flex-1 basis-[160px] text-[14px] font-medium leading-snug text-ink">{block.company}</h4>
        <Chip tone={chipTone(block.tone)} note={false}>
          {block.status}
        </Chip>
      </div>
      {block.next ? (
        <p className="px-3 py-2 text-[13px] leading-relaxed text-ink">
          <span className="text-[12px] font-medium text-ink-muted">Next step </span>
          {block.next}
        </p>
      ) : null}
      {block.facts.length > 0 ? (
        <dl className="grid grid-cols-[repeat(auto-fit,minmax(132px,1fr))] gap-x-3 gap-y-2 px-3 py-2.5">
          {block.facts.map((fact, i) => (
            <div key={`${i}-${fact.label}`} className="min-w-0">
              <dt className="text-[12px] text-ink-muted">{fact.label}</dt>
              <dd className="break-words text-[13px] tabular-nums text-ink">{fact.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {block.open.length > 0 ? (
        <div className="px-3 py-2.5">
          <p className="text-[12px] font-medium text-ink-muted">
            Open items <span className="tabular-nums">({block.open.length})</span>
          </p>
          <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[13px] leading-relaxed text-ink-2 marker:text-ink-muted">
            {block.open.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {block.href ? (
        <div className="flex justify-end px-3 py-2">
          <OpenLink href={block.href} label={`Open client ${block.company}`}>
            Open client
          </OpenLink>
        </div>
      ) : null}
    </section>
  );
}
