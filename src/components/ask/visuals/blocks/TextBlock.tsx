import type { BlockOf } from '@/data/ask/blocks';

/** A short paragraph. Line breaks in the text are kept. */
export function TextBlock({ block }: { block: BlockOf<'text'> }) {
  return <p className="max-w-[68ch] whitespace-pre-line text-[13px] leading-relaxed text-ink-2">{block.text}</p>;
}
