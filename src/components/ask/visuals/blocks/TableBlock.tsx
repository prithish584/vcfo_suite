import type { BlockOf } from '@/data/ask/blocks';
import { cn } from '@/lib/utils';
import { BlockTitle } from './shared';

/**
 * A small table. The first column names the row. Number columns are right-aligned in tabular
 * figures. A wide table scrolls inside its own frame, so the page never scrolls sideways.
 */
export function TableBlock({ block }: { block: BlockOf<'table'> }) {
  const numeric = new Set(block.numeric ?? []);
  const cell = (i: number) => cn('px-3 py-2 align-top', numeric.has(i) ? 'whitespace-nowrap text-right tabular-nums' : 'text-left');
  return (
    <section>
      <BlockTitle>{block.title}</BlockTitle>
      <div className="overflow-x-auto rounded-md border border-line bg-surface-raised">
        <table className="w-full border-collapse text-[13px]">
          {block.title ? <caption className="sr-only">{block.title}</caption> : null}
          <thead>
            <tr className="bg-surface-sunken">
              {block.columns.map((col, i) => (
                <th key={i} scope="col" className={cn(cell(i), 'whitespace-nowrap text-[12px] font-medium text-ink-muted')}>
                  {col}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {block.rows.map((row, r) => (
              <tr key={r} className="border-t border-line">
                {block.columns.map((_, i) =>
                  i === 0 ? (
                    <th key={i} scope="row" className={cn(cell(i), 'font-medium text-ink')}>
                      {row[i] ?? ''}
                    </th>
                  ) : (
                    <td key={i} className={cn(cell(i), 'text-ink-2')}>
                      {row[i] ?? ''}
                    </td>
                  ),
                )}
              </tr>
            ))}
          </tbody>
          {block.totalRow ? (
            <tfoot>
              <tr className="border-t border-line-strong bg-surface-sunken">
                {block.columns.map((_, i) =>
                  i === 0 ? (
                    <th key={i} scope="row" className={cn(cell(i), 'font-semibold text-ink')}>
                      {block.totalRow?.[i] ?? ''}
                    </th>
                  ) : (
                    <td key={i} className={cn(cell(i), 'font-semibold text-ink')}>
                      {block.totalRow?.[i] ?? ''}
                    </td>
                  ),
                )}
              </tr>
            </tfoot>
          ) : null}
        </table>
      </div>
    </section>
  );
}
