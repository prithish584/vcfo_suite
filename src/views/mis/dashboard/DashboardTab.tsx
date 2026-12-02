'use client';

import { usePathname } from 'next/navigation';
import { StatCard } from '@/components/dash/StatCard';
import { useDraftMonth } from '@/hooks/use-mis';
import { useMisViews } from '@/hooks/use-mis-views';
import type { MisSnapshot } from '@/lib/mis/model';
import { sectionModel } from '@/lib/mis/section-views';
import type { MisSectionKey } from '@/lib/mis/views';
import { cn } from '@/lib/utils';
import { exact, monthLabel, pct } from '../format';
import type { SkippedFileDto, StagedUploadDto } from '@/lib/mis/wire';
import { DataCards } from '../uploads/DataCards';
import { CfoNotesCard } from './CfoNotesCard';
import { ChecksPanel } from './ChecksPanel';
import { OhAllocCard } from './OhAllocCard';
import { SectionPanel } from './SectionPanel';

/**
 * The Dashboard tab, laid out as the seniors' reference (owner, 2 Dec 2026). The month's files come
 * in through "Upload data" in the page header; what a file raises (Apply, new ledgers, new people)
 * shows first, in `DataCards`. Then the five KPI tiles with the change against last month, and the
 * three sections side by side (stacked on narrower screens):
 *
 *  1. Organisation level: P&L Composition, Cost Structure, Profit Contribution, Monthly vs YTD.
 *  2. Client level: Cost by Client, Revenue by Client, EBITDA by Client, Client Profitability %.
 *  3. Service line level: Revenue, EBITDA, Profitability % and Cost by Service Line.
 *
 * Each section has its own "Chart view" menu and an Expand link that opens the view in a new tab.
 * A view changes the chart and the table, never the figures (src/lib/mis/section-views.ts). The
 * choice is the viewer's own (src/hooks/use-mis-views.ts) and the Excel and PDF draw the same.
 * Every amount is exact. The checks, OH allocation and CFO notes sit under the three sections.
 */

function delta(now: number, before: number | undefined | null): { value: number; label: string } | undefined {
  if (before === undefined || before === null || before === 0) return undefined;
  return {
    value: Math.round(((now - before) / Math.abs(before)) * 1000) / 10,
    label: '%',
  };
}

function Tile({ label, value, change, danger }: { label: string; value: string; change?: { value: number; label: string }; danger?: boolean }) {
  return <StatCard className="px-3 py-2.5" label={label} value={<span className={cn('text-[17px]', danger && 'text-danger')}>{value}</span>} delta={change} />;
}

function KpiStrip({ snapshot }: { snapshot: MisSnapshot }) {
  const k = snapshot.kpis;
  const prev = k.previous;
  const money = exact;
  const marginDelta =
    prev && k.ebitdaPct !== null && prev.ebitdaPct !== null
      ? {
          value: Math.round((k.ebitdaPct - prev.ebitdaPct) * 10000) / 100,
          label: 'pts',
        }
      : undefined;
  return (
    <div className="grid grid-cols-2 gap-2 md:grid-cols-3 xl:grid-cols-5">
      <Tile label="REVENUE" value={money(k.revenue)} change={delta(k.revenue, prev?.revenue)} />
      <Tile label="EBITDA" value={money(k.ebitda)} change={delta(k.ebitda, prev?.ebitda)} danger={k.ebitda < 0} />
      <Tile label="EBITDA %" value={pct(k.ebitdaPct, 2)} change={marginDelta} />
      <Tile label="PAT" value={money(k.pat)} change={delta(k.pat, prev?.pat)} danger={k.pat < 0} />
      <Tile label="CASH & BANK" value={money(k.cashClosing)} change={delta(k.cashClosing, prev?.cashClosing)} />
    </div>
  );
}

/**
 * The KPI tiles and the three sections of one snapshot. `expandHref` builds the Expand link of a
 * section in its current view; without it (a published version) there is no Expand.
 */
export function DashboardView({ snapshot, expandHref }: { snapshot: MisSnapshot; expandHref?: (section: MisSectionKey, view: string) => string }) {
  const { views, charts, setView, setChart } = useMisViews();
  return (
    <div className="flex flex-col gap-3">
      <KpiStrip snapshot={snapshot} />
      <div className="grid items-stretch gap-3 xl:grid-cols-3">
        <SectionPanel
          model={sectionModel(snapshot, 'org', views.org, charts.org)}
          section="org"
          view={views.org}
          onView={(v) => setView('org', v)}
          onChart={(k) => setChart('org', k)}
          expandHref={expandHref?.('org', views.org)}
        />
        <SectionPanel
          model={sectionModel(snapshot, 'clients', views.clients, charts.clients)}
          section="clients"
          view={views.clients}
          onView={(v) => setView('clients', v)}
          onChart={(k) => setChart('clients', k)}
          expandHref={expandHref?.('clients', views.clients)}
        />
        <SectionPanel
          model={sectionModel(snapshot, 'lines', views.lines, charts.lines)}
          section="lines"
          view={views.lines}
          onView={(v) => setView('lines', v)}
          onChart={(k) => setChart('lines', k)}
          expandHref={expandHref?.('lines', views.lines)}
        />
      </div>
    </div>
  );
}

export function DashboardTab({
  bookId,
  month,
  onOpenMonth,
  staged = [],
  onStagedRemove = () => undefined,
  skipped = [],
  onSkippedDismiss = () => undefined,
}: {
  bookId: string;
  month: string;
  onOpenMonth: (month: string) => void;
  /** The uploads just read from the header's Upload data menu, each with Discard or Apply; one that is applied or discarded is removed. */
  staged?: StagedUploadDto[];
  onStagedRemove?: (uploadId: string) => void;
  /** The files of that import the app could not use, named until dismissed. */
  skipped?: SkippedFileDto[];
  onSkippedDismiss?: () => void;
}) {
  const draft = useDraftMonth(bookId, month);
  const pathname = usePathname();
  const snap = draft.data?.snapshot;
  const expandHref = (section: MisSectionKey, view: string) => `${(pathname ?? '').replace(/\/$/, '')}/view?${new URLSearchParams({ book: bookId, month, section, view }).toString()}`;
  return (
    <div className="flex flex-col gap-3">
      <DataCards bookId={bookId} month={month} staged={staged} onStagedRemove={onStagedRemove} skipped={skipped} onSkippedDismiss={onSkippedDismiss} onOpenMonth={onOpenMonth} />
      {snap && draft.data?.uploads.tb ? (
        <DashboardView snapshot={snap} expandHref={expandHref} />
      ) : draft.isLoading ? null : (
        <p className="px-1 text-[13px] text-ink-muted">No trial balance applied for {monthLabel(month)} yet. Use Upload data at the top, then Upload Tally, to see the figures.</p>
      )}
      {/* Checks first: they decide whether the month can be exported. The three cards share one height. */}
      <div className="grid gap-3 lg:grid-cols-2 xl:grid-cols-3">
        <ChecksPanel bookId={bookId} month={month} className="h-full" />
        <OhAllocCard bookId={bookId} month={month} className="h-full" />
        <CfoNotesCard bookId={bookId} month={month} className="h-full lg:col-span-2 xl:col-span-1" />
      </div>
    </div>
  );
}
