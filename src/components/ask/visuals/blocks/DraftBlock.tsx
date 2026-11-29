import type { BlockOf } from '@/data/ask/blocks';
import { Tag } from '@/components/ui/spectrum-chip';
import { BLOCK_FRAME, OpenLink } from './shared';

const CHANNEL = { email: 'Email draft', whatsapp: 'WhatsApp draft' } as const;

/** A message drafted for a person to check. The chat never sends it; the link opens the draft. */
export function DraftBlock({ block }: { block: BlockOf<'draft'> }) {
  return (
    <section className={`${BLOCK_FRAME} divide-y divide-line`} aria-label={CHANNEL[block.channel]}>
      <div className="px-3 py-2.5">
        <Tag>{CHANNEL[block.channel]}</Tag>
        {block.to || block.subject ? (
          <dl className="mt-2 grid grid-cols-[max-content_minmax(0,1fr)] gap-x-2 gap-y-0.5 text-[13px]">
            {block.to ? (
              <>
                <dt className="text-[12px] leading-[1.6] text-ink-muted">To</dt>
                <dd className="break-words text-ink">{block.to}</dd>
              </>
            ) : null}
            {block.subject ? (
              <>
                <dt className="text-[12px] leading-[1.6] text-ink-muted">Subject</dt>
                <dd className="break-words font-medium text-ink">{block.subject}</dd>
              </>
            ) : null}
          </dl>
        ) : null}
      </div>
      <p className="max-w-[72ch] whitespace-pre-wrap break-words px-3 py-2.5 text-[13px] leading-relaxed text-ink-2">{block.body}</p>
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
        <p className="text-[12px] text-ink-muted">Not sent. Check it before you send it.</p>
        {block.href ? <OpenLink href={block.href}>Open draft</OpenLink> : null}
      </div>
    </section>
  );
}
