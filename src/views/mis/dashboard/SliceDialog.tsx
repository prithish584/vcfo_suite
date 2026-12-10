'use client';

import { Modal } from '@/components/ui/modal';
import type { TableCell } from '@/lib/mis/section-views';
import { cn } from '@/lib/utils';
import { cellText } from './cell-text';
import { groupTotal, nameOf, rowsFor, type SliceTable } from './slice-details';

/**
 * What a click on a donut slice or legend row opens (owner, 10 Dec 2026: "open a pop-up when we click
 * on a divided section… so that the main dashboard is never disturbed"). `names` are the rows it
 * stands for: one client or line, or every member of a group ("Others (11)", a margin range, the
 * loss-makers). A `group` always shows a table, so each row keeps its name, even when it holds one.
 * `chips` are the short facts under the title, such as its share of the ring.
 */
export type PickedSlice = { title: string; names: string[]; group: boolean; chips: Array<{ text: string; danger?: boolean }> };


const NUM = 'whitespace-nowrap text-right font-mono text-[12px] tabular-nums';
const negative = (c: TableCell | undefined) => typeof c?.value === 'number' && c.value < 0;

export function SliceDialog({ picked, table, eyebrow, onClose }: { picked: PickedSlice | null; table?: SliceTable; eyebrow?: string; onClose: () => void }) {
  const rows = picked ? rowsFor(table, picked.names) : [];
  const head = table?.head ?? [];
  const single = Boolean(picked && !picked.group);
  return (
    <Modal
      open={Boolean(picked)}
      onOpenChange={(open) => (open ? null : onClose())}
      title={picked?.title ?? ''}
      eyebrow={eyebrow}
      size={single ? 'sm' : head.length > 4 ? 'lg' : 'md'}
      flush={!single}
      sub={picked?.chips.map((c) => (
        <span key={c.text} className={cn('rounded-full bg-surface-sunken px-2 py-0.5 text-[12px] tabular-nums', c.danger ? 'text-danger' : 'text-ink-2')}>
          {c.text}
        </span>
      ))}
    >
      {!picked ? null : !rows.length ? (
        <ul className={cn('flex flex-col gap-1 text-[13px] text-ink-2', !single && 'p-4 md:px-5')}>
          {picked.names.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      ) : single ? (
        <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-2 text-[13px]">
          {head.slice(1).map((h, j) => {
            const c = rows[0].cells[j + 1];
            return c ? (
              <div key={h} className="contents">
                <dt className="text-ink-muted">{h}</dt>
                <dd className={cn(NUM, 'font-semibold', negative(c) ? 'text-danger' : 'text-ink')}>{cellText(c)}</dd>
              </div>
            ) : null;
          })}
        </dl>
      ) : (
        <div className="overflow-x-auto px-4 pb-2 md:px-5">
          <table className="w-full border-collapse text-[13px]">
            <thead>
              <tr className="border-b border-line text-[11px] uppercase tracking-[0.04em] text-ink-muted">
                {head.map((h, j) => (
                  <th key={h} className={cn('px-1.5 py-2 font-semibold', j ? 'text-right' : 'text-left')}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line-soft">
              {rows.map((r) => (
                <tr key={nameOf(r)}>
                  {r.cells.map((c, j) => (
                    <td key={j} className={cn('px-1.5 py-1.5', j ? cn(NUM, negative(c) ? 'text-danger' : 'text-ink') : 'text-ink-2')}>
                      {cellText(c)}
                    </td>
                  ))}
                </tr>
              ))}
              {rows.length > 1 ? (
                <tr className="border-t border-line bg-surface-sunken font-semibold">
                  {groupTotal(rows, head.length).map((t, j) => (
                    <td key={j} className={cn('px-1.5 py-1.5', j ? cn(NUM, t.startsWith('−') ? 'text-danger' : 'text-ink') : 'text-ink')}>
                      {t}
                    </td>
                  ))}
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
}
