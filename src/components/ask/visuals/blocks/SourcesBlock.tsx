import Link from 'next/link';
import type { BlockOf } from '@/data/ask/blocks';
import { FileBadge } from '@/components/ui/file-badge';
import { cn } from '@/lib/utils';
import { BLOCK_FOCUS, BlockTitle } from './shared';

/** A name that ends in a file type the badge knows. Any other source has no badge. */
const FILE_NAME = /\.(pdf|docx?|xlsx?|jpe?g|png|zip|csv|txt)$/i;

/** The documents an answer was read from. A source with a link opens inside the app. */
export function SourcesBlock({ block }: { block: BlockOf<'sources'> }) {
  return (
    <section>
      <BlockTitle>Sources</BlockTitle>
      <ul className="space-y-1">
        {block.items.map((item, i) => {
          const meta = [item.kind, item.page ? `Page ${item.page}` : undefined].filter(Boolean).join(' · ');
          const body = (
            <>
              {FILE_NAME.test(item.name) ? <FileBadge name={item.name} /> : null}
              <span className={cn('min-w-0 truncate text-[13px] text-ink', item.href && 'underline-offset-2 group-hover:underline')}>{item.name}</span>
              {meta ? <span className="flex-none text-[12px] tabular-nums text-ink-muted">{meta}</span> : null}
            </>
          );
          const cls = 'flex min-h-[28px] min-w-0 items-center gap-2';
          return (
            <li key={`${i}-${item.name}`}>
              {item.href ? (
                <Link href={item.href} className={cn(cls, 'group rounded-md', BLOCK_FOCUS)}>
                  {body}
                </Link>
              ) : (
                <div className={cls}>{body}</div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
