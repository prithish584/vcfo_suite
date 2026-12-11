'use client';

import { useMyAccess } from '@/hooks/use-my-access';
import { usePathname } from 'next/navigation';
import { StatCard } from '@/components/dash/StatCard';
import { useDraftMonth } from '@/hooks/use-mis';
import { useMisViews } from '@/hooks/use-mis-views';
import { sbcLook, type MisSnapshot } from '@/lib/mis/model';
import { compactTable, sectionModel, type SectionModel } from '@/lib/mis/section-views';
import type { MisSectionKey } from '@/lib/mis/views';
import { cn } from '@/lib/utils';
import { exact, monthLabel, pct } from '../format';
import type { SkippedFileDto, StagedUploadDto } from '@/lib/mis/wire';
import { DataCards } from '../uploads/DataCards';
import { CfoNotesCard } from './CfoNotesCard';
import { ChecksPanel } from './ChecksPanel';
import { OhAllocCard } from './OhAllocCard';
import { SBC_CHART_VARS, SbcKpiStrip, SbcNotesStrip } from './SbcStyle';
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
 *
 * From 1280px the three sections sit side by side and line up as the Excel MIS sheet does (owner,
 * 3 Dec 2026): the grid has five row tracks (heading, chart, table title, table, note) that each
 * section takes as a subgrid, and every short table is padded to the row count of the longest one
 * with its totals last (`padToTotals`), so the totals of the three sections sit on one line.
 */
export function DashboardView({
  snapshot,
  expandHref,
  showProfitability = true,
}: {
  snapshot: MisSnapshot;
  expandHref?: (section: MisSectionKey, view: string) => string;
  /** False hides the client and service line sections (access key `mis_profitability.view`). */
  showProfitability?: boolean;
}) {
  const { views, charts, setView, setChart } = useMisViews();
  const models = {
    org: sectionModel(snapshot, 'org', views.org, charts.org),
    clients: sectionModel(snapshot, 'clients', views.clients, charts.clients),
    lines: sectionModel(snapshot, 'lines', views.lines, charts.lines),
  };
  const padTo = alignedRowCount(showProfitability ? Object.values(models) : [models.org]);
  const sbc = sbcLook(snapshot);
  return (
    <div className={cn('flex flex-col', sbc ? 'gap-3' : 'gap-2')} style={sbc ? SBC_CHART_VARS : undefined}>
      {sbc ? <SbcKpiStrip snapshot={snapshot} /> : <KpiStrip snapshot={snapshot} />}
      <div className={cn('grid gap-3 xl:gap-y-0', showProfitability ? 'xl:grid-cols-3' : 'xl:grid-cols-1')}>
        <SectionPanel
          model={models.org}
          section="org"
          view={views.org}
          onView={(v) => setView('org', v)}
          onChart={(k) => setChart('org', k)}
          expandHref={expandHref?.('org', views.org)}
          aligned
          padTo={padTo}
          sbc={sbc}
        />
        {showProfitability ? (
        <>
        <SectionPanel
          model={models.clients}
          section="clients"
          view={views.clients}
          onView={(v) => setView('clients', v)}
          onChart={(k) => setChart('clients', k)}
          expandHref={expandHref?.('clients', views.clients)}
          aligned
          padTo={padTo}
          sbc={sbc}
        />
        <SectionPanel
          model={models.lines}
          section="lines"
          view={views.lines}
          onView={(v) => setView('lines', v)}
          onChart={(k) => setChart('lines', k)}
          expandHref={expandHref?.('lines', views.lines)}
          aligned
          padTo={padTo}
          sbc={sbc}
        />
        </>
        ) : null}
      </div>
      {sbc ? <SbcNotesStrip snapshot={snapshot} /> : null}
    </div>
  );
}

/** The row count every dashboard table is padded to: the longest short table of the sections shown (an empty section has none). */
export function alignedRowCount(models: SectionModel[]): number {
  return Math.max(0, ...models.filter((m) => !m.empty).map((m) => compactTable(m).rows.length));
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
  const access = useMyAccess();
  const snap = draft.data?.snapshot;
  const expandHref = (section: MisSectionKey, view: string) => `${(pathname ?? '').replace(/\/$/, '')}/view?${new URLSearchParams({ book: bookId, month, section, view }).toString()}`;
  return (
    <div className="flex flex-col gap-3">
      <DataCards bookId={bookId} month={month} staged={staged} onStagedRemove={onStagedRemove} skipped={skipped} onSkippedDismiss={onSkippedDismiss} onOpenMonth={onOpenMonth} />
      {snap && draft.data?.uploads.tb ? (
        <DashboardView snapshot={snap} expandHref={expandHref} showProfitability={access.can('mis_profitability.view')} />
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
