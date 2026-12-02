'use client';

import { useState, type ReactNode } from 'react';
import { DashSection } from '@/components/dash/DashSection';
import type { SectionModel, TableCell, TableRow } from '@/lib/mis/section-views';
import { chartKindsFor, type MisChartKind, type MisSectionKey, type MisViews } from '@/lib/mis/views';
import { cn } from '@/lib/utils';
import { exactIn, hours, pct } from '../format';
import { ChartTypeSelect, SectionChart, ViewSelect } from './SectionChart';

/**
 * One section of the MIS dashboard as the seniors' reference lays it out (owner, 2 Dec 2026): the
 * "Chart view" (what is measured) and "Chart type" (donut, bar or line) menus and Expand in the heading, the chart, then the table for the same view with
 * this month and YTD. The Expand page (`MisViewPage`) renders the same panel at full width.
 */

const NUM = 'whitespace-nowrap text-right font-mono text-[12px] tabular-nums';
/** Rows shown before "Show all" on the dashboard; the Expand page shows every row. */
const ROW_LIMIT = 10;

function cellText(c: TableCell, currency: string): string {
  if (c.format === 'text') return String(c.value ?? '');
  if (c.value === null) return '–';
  if (typeof c.value === 'string') return c.value;
  if (c.format === 'pct') return pct(c.value, 2);
  if (c.format === 'hours') return hours(c.value);
  return exactIn(c.value, currency);
}

export function SectionTable({ model, all = false }: { model: SectionModel; all?: boolean }) {
  const [open, setOpen] = useState(false);
  // Rows keep their order (EBITDA sits between Overheads and Other income). A long table shows its
  // first plain rows until "Show all"; subtotals and totals always show.
  const body = model.rows.filter((r) => !r.kind);
  const hidden = !all && !open && body.length > ROW_LIMIT ? body.length - ROW_LIMIT : 0;
  let plain = 0;
  const shown = model.rows.filter((r) => r.kind || !hidden || ++plain <= ROW_LIMIT);
  const row = (r: TableRow, i: number) => (
    <tr
      key={`${i}-${String(r.cells[0]?.value)}`}
      className={cn(r.kind === 'total' && 'bg-highlight-soft font-semibold', r.kind === 'subtotal' && 'bg-surface-sunken/70 font-semibold', r.kind === 'rest' && 'text-ink-2')}
    >
      {r.cells.map((c, j) => {
        const negative = typeof c.value === 'number' && c.value < 0 && c.format !== 'text';
        return (
          <td key={j} className={cn('px-2.5 py-1.5 first:pl-4 last:pr-4', c.format === 'text' ? (j === 0 ? 'min-w-0 text-ink' : 'text-ink-muted') : NUM, negative && 'text-danger')}>
            {cellText(c, model.currency)}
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
              {model.head.map((h, i) => (
                <th key={h} className={cn('px-2.5 py-2 font-semibold first:pl-4 last:pr-4', i ? 'text-right' : 'text-left')}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line-soft">
            {shown.map(row)}
          </tbody>
        </table>
      </div>
      {hidden || open ? (
        <button type="button" className="self-start px-4 py-2 text-[12.5px] font-medium text-brand-text hover:underline" onClick={() => setOpen((v) => !v)}>
          {open ? 'Show fewer' : `Show all ${body.length}`}
        </button>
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
            <SectionChart chart={model.chart} large={large} money={(n) => exactIn(n, model.currency)} />
          </div>
          <div>
            <h4 className="px-4 pb-1 pt-3 text-[13px] font-semibold text-ink">{model.tableTitle}</h4>
            <SectionTable model={model} all={large} />
            {model.note ? <p className="px-4 pb-3 pt-1 text-[11.5px] text-ink-muted">{model.note}</p> : null}
          </div>
        </div>
      )}
    </DashSection>
  );
}
