'use client';

import type { ReactNode } from 'react';
import { DashSection } from '@/components/dash/DashSection';
import { compactTable, type SectionModel, type TableCell, type TableRow } from '@/lib/mis/section-views';
import { chartKindsFor, type MisChartKind, type MisSectionKey, type MisViews } from '@/lib/mis/views';
import { cn } from '@/lib/utils';
import { exact, hours, pct } from '../format';
import { ChartTypeSelect, SectionChart, ViewSelect } from './SectionChart';

/**
 * One section of the MIS dashboard as the seniors' reference lays it out (owner, 2 Dec 2026): the
 * "Chart view" (what is measured) and "Chart type" (donut, bar or line) menus and Expand in the heading, the chart, then the table for the same view with
 * this month and YTD. The dashboard keeps the table short (`compactTable`); the Expand page
 * (`MisViewPage`) renders the same panel at full width with every row and column.
 */

const NUM = 'whitespace-nowrap text-right font-mono text-[12px] tabular-nums';

function cellText(c: TableCell): string {
  if (c.format === 'text') return String(c.value ?? '');
  if (c.value === null) return '–';
  if (typeof c.value === 'string') return c.value;
  if (c.format === 'pct') return pct(c.value, 2);
  if (c.format === 'hours') return hours(c.value);
  return exact(c.value);
}

/**
 * The section's table. With `all` (the Expand page) it shows every row and column. On the dashboard
 * it shows the short table from `compactTable`: the first plain rows, the subtotals and the total in
 * their own order, and the view's main columns, with a "Full table" link to the Expand page when
 * anything was left out. The Excel and the PDF always carry the full table.
 */
export function SectionTable({ model, all = false, fullHref }: { model: SectionModel; all?: boolean; fullHref?: string }) {
  const { head, rows: shown, cut } = all ? { head: model.head, rows: model.rows, cut: false } : compactTable(model);
  const row = (r: TableRow, i: number) => (
    <tr
      key={`${i}-${String(r.cells[0]?.value)}`}
      className={cn(r.kind === 'total' && 'bg-highlight-soft font-semibold', r.kind === 'subtotal' && 'bg-surface-sunken/70 font-semibold', r.kind === 'rest' && 'text-ink-2')}
    >
      {r.cells.map((c, j) => {
        const negative = typeof c.value === 'number' && c.value < 0 && c.format !== 'text';
        return (
          <td key={j} className={cn('px-2.5 py-1.5 first:pl-4 last:pr-4', c.format === 'text' ? (j === 0 ? 'min-w-0 text-ink' : 'text-ink-muted') : NUM, negative && 'text-danger')}>
            {cellText(c)}
          </td>
        );
      })}
    </tr>
  );
  return (
    <div className="flex flex-col">
      <div className="overflow-x-auto">
        <table className="w-full text-[12.5px]">
          <thead>
            <tr className="border-b border-line text-[11px] uppercase tracking-[0.05em] text-ink-muted">
              {head.map((h, i) => (
                <th key={h} className={cn('px-2.5 py-2 font-semibold first:pl-4 last:pr-4', i ? 'text-right' : 'text-left')}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line-soft">{shown.map(row)}</tbody>
        </table>
      </div>
      {cut && fullHref ? (
        <a href={fullHref} target="_blank" rel="noopener" className="self-start px-4 py-2 text-[12.5px] font-medium text-brand-text hover:underline" title="Every row and column, in a new tab">
          Full table ›
        </a>
      ) : null}
    </div>
  );
}

export function SectionPanel<K extends MisSectionKey>({
  model,
  section,
  view,
  onView,
  onChart,
  expandHref,
  large = false,
  extra,
}: {
  model: SectionModel;
  section: K;
  view: MisViews[K];
  onView: (view: MisViews[K]) => void;
  onChart: (kind: MisChartKind) => void;
  /** The Expand link; left out on the Expand page itself. */
  expandHref?: string;
  large?: boolean;
  extra?: ReactNode;
}) {
  return (
    <DashSection
      title={model.title}
      meta={model.viewLabel}
      right={
        <span className="flex flex-wrap items-center gap-2">
          <ViewSelect section={section} value={view} onChange={onView} label={model.title} />
          <ChartTypeSelect kinds={chartKindsFor(section, view)} value={model.chartKind ?? chartKindsFor(section, view)[0]} onChange={onChart} label={model.title} />
          {expandHref ? (
            <a
              href={expandHref}
              target="_blank"
              rel="noopener"
              className="inline-flex h-control-sm items-center gap-1 rounded-md border border-line px-2.5 text-[12.5px] font-medium text-ink-2 hover:bg-surface-sunken"
              title="Open this view in a new tab"
            >
              <span aria-hidden>⤢</span> Expand
            </a>
          ) : null}
          {extra}
        </span>
      }
      className="flex h-full flex-col"
      flush
    >
      {model.empty ? (
        <p className="px-4 py-6 text-[13px] text-ink-muted">{model.empty}</p>
      ) : (
        <div className={cn(large && 'grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]')}>
          <div className="border-b border-line-soft px-4 py-3">
            <h4 className="mb-2 text-[12px] font-semibold text-ink-2">{model.chartTitle}</h4>
            <SectionChart chart={model.chart} large={large} compact={!large} />
          </div>
          <div>
            <h4 className="px-4 pb-1 pt-3 text-[13px] font-semibold text-ink">{model.tableTitle}</h4>
            <SectionTable model={model} all={large} fullHref={expandHref} />
            {model.note ? <p className="px-4 pb-3 pt-1 text-[11.5px] text-ink-muted">{model.note}</p> : null}
          </div>
        </div>
      )}
    </DashSection>
  );
}
