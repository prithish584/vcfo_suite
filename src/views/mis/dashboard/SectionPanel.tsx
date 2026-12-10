'use client';

import { useState, type ReactNode } from 'react';
import { DashSection } from '@/components/dash/DashSection';
import { compactTable, padToTotals, type SectionModel, type TableCell, type TableRow } from '@/lib/mis/section-views';
import { chartKindsFor, type MisChartKind, type MisSectionKey, type MisViews } from '@/lib/mis/views';
import { cn } from '@/lib/utils';
import { exact, hours, pct } from '../format';
import { SBC, SbcBanner } from './SbcStyle';
import { BAND_LABELS, bandHex } from '@/lib/mis/bands';
import { ChartTypeSelect, SectionChart, ViewSelect } from './SectionChart';

/**
 * One section of the MIS dashboard as the seniors' reference lays it out (owner, 2 Dec 2026): the
 * "Chart view" (what is measured) and "Chart type" (donut, bar or line) menus and Expand in the heading, the chart, then the table for the same view with
 * this month and YTD. The dashboard keeps the table short (`compactTable`); the Expand page
 * (`MisViewPage`) renders the same panel at full width with every row and column.
 *
 * On the dashboard (`aligned`) the three panels sit side by side from 1280px and line up like the
 * Excel MIS sheet (owner, 3 Dec 2026): each panel takes the dashboard grid's five row tracks as a
 * subgrid (heading, chart, table title, table, note), so the parts of the three panels start on the
 * same line, and every table is padded to the same number of rows (`padTo`, `padToTotals`) with its
 * totals on the last rows, so the totals sit on one line. Each row is one line high there (a long
 * label is cut short, with the whole label on hover), so equal row counts give equal heights.
 */

/** The figures: right-aligned tabular digits. The dashboard drops mono, which is wider, so three columns fit in a third of the screen. */
const NUM = 'whitespace-nowrap text-right text-[12px] tabular-nums';

function cellText(c: TableCell): string {
  if (c.format === 'text') return String(c.value ?? '');
  if (c.value === null) return '–';
  if (typeof c.value === 'string') return c.value;
  if (c.format === 'pct') return pct(c.value, 2);
  if (c.format === 'hours') return hours(c.value);
  return exact(c.value);
}

/** A padding row: no cells of its own, ruled like the others, shown only while the sections sit side by side. */
type Shown = TableRow & { pad?: true };
const PAD = (): Shown => ({ cells: [], pad: true });
/**
 * The closing rows that go to the bottom: the trailing totals, as in the Excel and the PDF, and a
 * subtotal right above them. The short table drops the "rest" rows, which leaves "Staff cost charged
 * to clients" right above "Total cost"; counting it keeps the two highlighted rows together at the
 * bottom instead of leaving the subtotal above the blank rows. No full table ends in a subtotal, so
 * on the full tables this is the Excel's rule exactly.
 */
const closing = (r: Shown) => r.kind === 'total' || r.kind === 'subtotal';

/**
 * The section's table. With `all` (the Expand page) it shows every row and column. On the dashboard
 * it shows the short table from `compactTable`: the first plain rows, the subtotals and the total in
 * their own order, and the view's main columns, with a "Full table" link to the Expand page when
 * anything was left out. The Excel and the PDF always carry the full table.
 *
 * `padTo` (the dashboard) stretches the short table to that many rows with its closing totals last
 * (`padToTotals`); the blank rows show only from 1280px, where the three sections sit side by side,
 * so stacked sections end at their totals.
 */
export function SectionTable({ model, all = false, fullHref, padTo, sbc = false }: { model: SectionModel; all?: boolean; fullHref?: string; padTo?: number; sbc?: boolean }) {
  const { head, rows, cut } = all ? { head: model.head, rows: model.rows, cut: false } : compactTable(model);
  const shown: Shown[] = !all && padTo ? padToTotals<Shown>(rows, padTo, closing, PAD) : rows;
  // One line per row on the dashboard from 1280px, so the three tables keep one row height.
  const oneLine = !all && padTo !== undefined;
  const row = (r: Shown, i: number) =>
    r.pad ? (
      <tr key={`pad-${i}`} aria-hidden data-pad="" className="hidden xl:table-row">
        {head.map((_, j) => (
          <td key={j} className="px-1.5 py-1.5 first:pl-4 last:pr-4 text-[12px]">
            {'\u00a0'}
          </td>
        ))}
      </tr>
    ) : (
      <tr
        key={`${i}-${String(r.cells[0]?.value)}`}
        className={cn(r.kind === 'total' && (sbc ? SBC.totalRow : 'bg-highlight-soft font-semibold'), r.kind === 'subtotal' && (sbc ? SBC.subtotalRow : 'bg-surface-sunken/70 font-semibold'), r.kind === 'rest' && 'text-ink-2')}
      >
        {r.cells.map((c, j) => {
          const negative = typeof c.value === 'number' && c.value < 0 && c.format !== 'text';
          const label = c.format === 'text' && j === 0;
          return (
            <td
              key={j}
              title={label && oneLine ? cellText(c) : undefined}
              className={cn(
                'py-1.5 first:pl-4 last:pr-4',
                all ? 'px-2.5' : 'px-1.5',
                c.format === 'text' ? (j === 0 ? 'text-ink' : 'text-ink-muted') : cn(NUM, all && 'font-mono'),
                label && oneLine && 'xl:w-full xl:max-w-0 xl:truncate',
                negative && 'text-danger',
              )}
            >
              {label && r.band ? (
                // The row's band (Client and Service line sections): the same colour as its slice or bar.
                <i className="mr-1.5 inline-block h-2 w-2 rounded-full align-[1px]" style={{ backgroundColor: bandHex(r.band) }} title={BAND_LABELS[r.band]} aria-label={BAND_LABELS[r.band]} />
              ) : null}
              {cellText(c)}
            </td>
          );
        })}
      </tr>
    );
  return (
    <div className="flex flex-col">
      <div className="overflow-x-auto">
        <table className="w-full text-[12px]">
          <thead>
            <tr className={cn('border-b border-line text-[11px] leading-tight tracking-[0.04em]', sbc ? cn(SBC.head, 'normal-case') : 'uppercase text-ink-muted')}>
              {head.map((h, i) => (
                // From 1280px every heading is two lines high, so a heading that wraps does not push one table's rows below the others'.
                <th key={h} className={cn('py-2 font-semibold first:pl-4 last:pr-4', all ? 'px-2.5' : 'px-1.5', oneLine && 'xl:h-[2.75rem] xl:max-h-[2.75rem] xl:align-bottom', i ? 'text-right' : 'text-left')}>
                  {oneLine ? (
                    // A heading longer than two lines ("YTD Apr–Oct" in a narrow column) is cut to two, with the full text on hover.
                    <span className="xl:line-clamp-2" title={h}>
                      {h}
                    </span>
                  ) : (
                    h
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line-soft">{shown.map(row)}</tbody>
        </table>
      </div>
      {cut && fullHref ? (
        <a href={fullHref} target="_blank" rel="noopener" className="self-start px-4 py-1.5 text-[12px] font-medium text-brand-text hover:underline" title="Every row and column, in a new tab">
          Full table ›
        </a>
      ) : null}
    </div>
  );
}

/**
 * A note's first sentence and the rest. A sentence ends at ".", "!" or "?" followed by a space and a
 * capital letter or a digit, so "e.g. rent" and "₹1.5" do not split it. Pure.
 */
export function splitNote(note: string): { first: string; rest: string } {
  const m = /^(.+?[.!?])\s+(?=[A-Z0-9“"(])/.exec(note);
  return m ? { first: m[1], rest: note.slice(m[0].length) } : { first: note, rest: '' };
}

/** The line under a table: small and muted, the first sentence only, the rest behind "More" (and on hover). */
export function SectionNote({ note, className }: { note: string; className?: string }) {
  const [open, setOpen] = useState(false);
  const { first, rest } = splitNote(note);
  return (
    <p className={cn('px-4 pb-2.5 pt-1 text-[11px] leading-snug text-ink-muted', className)} title={rest ? note : undefined}>
      {open ? note : first}
      {rest ? (
        <>
          {' '}
          <button type="button" className="font-medium text-brand-text hover:underline" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
            {open ? 'Less' : 'More'}
          </button>
        </>
      ) : null}
    </p>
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
  aligned = false,
  padTo,
  extra,
  sbc = false,
}: {
  model: SectionModel;
  section: K;
  view: MisViews[K];
  onView: (view: MisViews[K]) => void;
  onChart: (kind: MisChartKind) => void;
  /** The Expand link; left out on the Expand page itself. */
  expandHref?: string;
  large?: boolean;
  /** The dashboard: the panel takes the dashboard grid's five row tracks as a subgrid from 1280px. */
  aligned?: boolean;
  /** The dashboard: the number of rows every table is padded to, so the totals line up. */
  padTo?: number;
  extra?: ReactNode;
  /** The branded SBC look (MisSettings.dashboardStyle): a navy banner over the panel, navy table headings. */
  sbc?: boolean;
}) {
  const kinds = chartKindsFor(section, view);
  const chart = (
    <div className="border-b border-line-soft px-4 py-3">
      {/* The trial look drops the line above the chart; the section banner and the view menu already name it. */}
      {sbc ? null : <h4 className="mb-2 text-[12px] font-semibold text-ink-2">{model.chartTitle}</h4>}
      <SectionChart chart={model.chart} bands={model.bands} large={large} compact={!large} bare={sbc} />
    </div>
  );
  const table = (
    <>
      <h4 className="px-4 pb-1 pt-2.5 text-[13px] font-semibold text-ink">{model.tableTitle}</h4>
      <SectionTable model={model} all={large} fullHref={expandHref} padTo={padTo} sbc={sbc} />
      {model.note ? <SectionNote note={model.note} /> : <span />}
    </>
  );
  const controls = (
    // One row: view, type and Expand; it wraps only when the panel is narrower than a third of a 1440px screen.
    <span className="flex min-w-0 max-w-full flex-wrap items-center gap-1.5 xl:flex-nowrap">
      <ViewSelect section={section} value={model.view as typeof view} onChange={onView} label={model.title} compact options={model.viewMenu} />
      <ChartTypeSelect kinds={kinds} value={model.chartKind ?? kinds[0]} onChange={onChart} label={model.title} compact />
      {expandHref ? (
        <a
          href={expandHref}
          target="_blank"
          rel="noopener"
          className="inline-flex h-control-sm shrink-0 items-center gap-1 rounded-md border border-line px-2 text-[12px] font-medium text-ink-2 hover:bg-surface-sunken"
          title="Open this view in a new tab"
        >
          <span aria-hidden>⤢</span> Expand
        </a>
      ) : null}
      {extra}
    </span>
  );
  if (sbc && !large) {
    // Same five row tracks as the standard panel (heading, chart, table title, table, note), so the three panels still line up.
    return (
      <section className={cn('flex h-full flex-col overflow-hidden rounded-xl border border-line bg-surface-raised shadow-sm', aligned && 'xl:row-span-5 xl:grid xl:grid-rows-subgrid')}>
        <div>
          <SbcBanner section={section} />
          <div className="flex justify-center px-3 py-2">{controls}</div>
        </div>
        {model.empty ? (
          <p className="px-4 py-6 text-[13px] text-ink-muted xl:row-span-4">{model.empty}</p>
        ) : (
          <>
            {chart}
            {table}
          </>
        )}
      </section>
    );
  }
  return (
    <DashSection
      title={model.title}
      meta={model.viewLabel}
      right={controls}
      className={cn('flex h-full flex-col', aligned && 'xl:row-span-5 xl:grid xl:grid-rows-subgrid')}
      bodyClassName={aligned ? 'xl:row-span-4 xl:grid xl:grid-rows-subgrid' : undefined}
      flush
    >
      {model.empty ? (
        <p className="px-4 py-6 text-[13px] text-ink-muted xl:row-span-4">{model.empty}</p>
      ) : large ? (
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
          {chart}
          <div>{table}</div>
        </div>
      ) : (
        <>
          {chart}
          {table}
        </>
      )}
    </DashSection>
  );
}
