'use client';

import { usePathname } from 'next/navigation';
import { StatCard } from '@/components/dash/StatCard';
import { SbcLogo } from '@/components/brand/SbcLogo';
import { useDraftMonth, useSnapshotInCurrency } from '@/hooks/use-mis';
import { useMisViews, type MisCurrency } from '@/hooks/use-mis-views';
import { rateNote } from '@/lib/mis/currency';
import type { MisSnapshot } from '@/lib/mis/model';
import { sectionModel, ytdNote } from '@/lib/mis/section-views';
import type { MisSectionKey } from '@/lib/mis/views';
import { cn } from '@/lib/utils';
import { exactIn, monthLabel, monthLong, pct } from '../format';
import type { StagedUploadDto } from '@/lib/mis/wire';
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

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "2026-11" → "1-Nov-2026 to 30-Nov-2026"; with `to`, from the first month's first day to the last month's last day. */
function periodRange(from: string, to: string = from): string {
  const [fy, fm] = from.split('-').map(Number);
  const [ty, tm] = to.split('-').map(Number);
  const last = new Date(Date.UTC(ty, tm, 0)).getUTCDate();
  return `1-${MON[fm - 1]}-${fy} to ${last}-${MON[tm - 1]}-${ty}`;
}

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

/** INR or USD for this viewer (owner, 2 Dec 2026); INR by default. */
export function CurrencySwitch({ value, onChange }: { value: MisCurrency; onChange: (c: MisCurrency) => void }) {
  return (
    <div role="radiogroup" aria-label="Currency" className="inline-flex rounded-md border-1.5 border-line-strong bg-surface-raised p-0.5 text-[12.5px] font-semibold">
      {(['INR', 'USD'] as const).map((c) => (
        <button
          key={c}
          type="button"
          role="radio"
          aria-checked={value === c}
          onClick={() => onChange(c)}
          className={cn('rounded-[5px] px-2.5 py-1', value === c ? 'bg-brand text-on-brand' : 'text-ink-2 hover:bg-surface-sunken')}
        >
          {c === 'INR' ? '₹ INR' : '$ USD'}
        </button>
      ))}
    </div>
  );
}

/**
 * The top of the dashboard as the seniors' reference has it: the SBC and VCFO Suite logos, the
 * title and the client, then the month, the YTD period and the currency (the INR/USD switch).
 */
export function MisHeader({ snapshot, currency, onCurrency, fxProblem }: { snapshot: MisSnapshot; currency: MisCurrency; onCurrency: (c: MisCurrency) => void; fxProblem?: string | null }) {
  const ytd = snapshot.ytd;
  const missing = ytdNote(ytd);
  const rate = rateNote(snapshot, monthLabel(snapshot.month));
  return (
    <header className="flex flex-wrap items-center gap-x-5 gap-y-3 rounded-lg border border-line bg-surface-raised px-4 py-3">
      <div className="flex items-center gap-3">
        <SbcLogo variant="lockup" size={30} decorative={false} />
        <span className="h-8 w-px bg-line" aria-hidden />
        {/* eslint-disable-next-line @next/next/no-img-element -- a static brand lockup, as the sidebar shows it */}
        <img src="/client-portal/vcfo-logo-on-white.webp" alt="VCFO Suite" className="h-7 w-auto dark:hidden" />
        {/* eslint-disable-next-line @next/next/no-img-element -- the same lockup for the dark theme */}
        <img src="/client-portal/vcfo-logo-on-black.webp" alt="VCFO Suite" className="hidden h-7 w-auto dark:block" />
      </div>
      <div className="min-w-0">
        <h2 className="text-[19px] font-semibold leading-tight text-ink">Monthly MIS Dashboard</h2>
        <p className="text-[13px] text-ink-2">{snapshot.orgName}</p>
      </div>
      <div className="ml-auto flex flex-wrap items-center gap-3">
        <div className="text-right text-[12.5px] leading-snug text-ink-muted">
          <p className="text-[14px] font-semibold text-ink">{monthLong(snapshot.month)}</p>
          <p>
            Period {periodRange(snapshot.month)}
            {ytd ? ` · YTD ${periodRange(ytd.from, ytd.to)}` : ''} · {currency === 'USD' && snapshot.currency === 'USD' ? 'US$' : 'INR (₹)'}, exact
          </p>
          {rate ? <p>{rate}</p> : null}
          {missing && ytd ? <p className="font-medium text-warning">{missing}</p> : null}
          {fxProblem ? <p className="font-medium text-warning">{fxProblem}</p> : null}
        </div>
        <CurrencySwitch value={currency} onChange={onCurrency} />
      </div>
    </header>
  );
}

function KpiStrip({ snapshot }: { snapshot: MisSnapshot }) {
  const k = snapshot.kpis;
  const prev = k.previous;
  const money = (n: number) => exactIn(n, snapshot.currency);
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
export function DashboardView({
  snapshot: inr,
  bookId = null,
  expandHref,
}: {
  snapshot: MisSnapshot;
  /** The book, for the US dollar rates; without it (a test) the currency switch stays on INR. */
  bookId?: string | null;
  expandHref?: (section: MisSectionKey, view: string) => string;
}) {
  const { views, charts, currency, setView, setChart, setCurrency } = useMisViews();
  const shown = useSnapshotInCurrency(bookId, inr.month, inr, bookId ? currency : 'INR');
  const snapshot = shown.snapshot ?? inr;
  return (
    <div className="flex flex-col gap-3">
      <MisHeader snapshot={snapshot} currency={currency} onCurrency={setCurrency} fxProblem={shown.loading ? 'Loading the US dollar rates…' : shown.fxProblem} />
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
  staged = null,
  onStagedChange = () => undefined,
}: {
  bookId: string;
  month: string;
  onOpenMonth: (month: string) => void;
  /** The file just uploaded from the header's Upload data menu, with Discard or Apply. */
  staged?: StagedUploadDto | null;
  onStagedChange?: (staged: StagedUploadDto | null) => void;
}) {
  const draft = useDraftMonth(bookId, month);
  const pathname = usePathname();
  const snap = draft.data?.snapshot;
  const expandHref = (section: MisSectionKey, view: string) => `${(pathname ?? '').replace(/\/$/, '')}/view?${new URLSearchParams({ book: bookId, month, section, view }).toString()}`;
  return (
    <div className="flex flex-col gap-3">
      <DataCards bookId={bookId} month={month} staged={staged} onStagedChange={onStagedChange} onOpenMonth={onOpenMonth} />
      {snap && draft.data?.uploads.tb ? (
        <DashboardView snapshot={snap} bookId={bookId} expandHref={expandHref} />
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
