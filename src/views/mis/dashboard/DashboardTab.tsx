'use client';

import { DashSection } from '@/components/dash/DashSection';
import { StatCard } from '@/components/dash/StatCard';
import { useDraftMonth } from '@/hooks/use-mis';
import { useMisViews } from '@/hooks/use-mis-views';
import type { MisSnapshot } from '@/lib/mis/model';
import { clientItems, clientRows, hasClientRevenue, lineItems, lineSplit, orgBars, orgSlices, orgStatementRows, orgSteps } from '@/lib/mis/sections';
import { cn } from '@/lib/utils';
import { exact, exactChange, monthLabel, pct } from '../format';
import type { StagedUploadDto } from '@/lib/mis/wire';
import { DataCards } from '../uploads/DataCards';
import { CfoNotesCard } from './CfoNotesCard';
import { ChecksPanel } from './ChecksPanel';
import { OhAllocCard } from './OhAllocCard';
import { SectionChart, ViewAs } from './SectionChart';

/**
 * The Dashboard tab (owner, 1 Dec 2026: "divide the view into 3 sections"). The month's files come
 * in through "Upload data" in the page header; what a file raises (Apply, new ledgers, new people)
 * shows first, in `DataCards`. Below it the month is split into three columns side by
 * side, stacked on narrower screens:
 *
 *  1. Organisation level: revenue down to PAT, the KPI tiles and the P&L against last month.
 *  2. Client level revenue: each client's revenue (from the sales file), staff cost (from entomo)
 *     and margin; "Client level cost" when the month has no sales file yet.
 *  3. Service line revenue: revenue, cost and EBITDA per line, and where each line's revenue goes.
 *
 * Each column has its own "View as" menu (bar graph, donut chart or crypto line). The choice is the
 * viewer's own (src/hooks/use-mis-views.ts) and the Excel and PDF exports draw the same. Every
 * amount is exact, with the paise when there are any. The checks, OH allocation and CFO notes sit
 * under the three columns. Everything comes from one snapshot (src/lib/mis/sections.ts).
 */

const NUM = 'whitespace-nowrap text-right font-mono text-[12px] tabular-nums';

function delta(now: number, before: number | undefined | null): { value: number; label: string } | undefined {
  if (before === undefined || before === null || before === 0) return undefined;
  return { value: Math.round(((now - before) / Math.abs(before)) * 1000) / 10, label: '%' };
}

/** A KPI tile: the exact figure at a size that fits two tiles to a column row. */
function Tile({ label, value, change, danger }: { label: string; value: string; change?: { value: number; label: string }; danger?: boolean }) {
  return <StatCard className="px-3 py-2.5" label={label} value={<span className={cn('text-[16px]', danger && 'text-danger')}>{value}</span>} delta={change} />;
}

function Table({ head, children }: { head: string[]; children: React.ReactNode }) {
  return (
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
        <tbody className="divide-y divide-line-soft">{children}</tbody>
      </table>
    </div>
  );
}

const Cell = ({ children, num, strong, tone }: { children: React.ReactNode; num?: boolean; strong?: boolean; tone?: 'up' | 'down' }) => (
  <td className={cn('px-2.5 py-1.5 first:pl-4 last:pr-4', num ? NUM : 'min-w-0 text-ink', strong && 'font-semibold', tone === 'up' && 'text-positive', tone === 'down' && 'text-danger')}>{children}</td>
);

function OrgSection({ snapshot }: { snapshot: MisSnapshot }) {
  const { views, setView } = useMisViews();
  const s = snapshot.statement;
  const k = snapshot.kpis;
  const prev = k.previous;
  const marginDelta = prev && k.ebitdaPct !== null && prev.ebitdaPct !== null ? { value: Math.round((k.ebitdaPct - prev.ebitdaPct) * 1000) / 10, label: 'pts' } : undefined;
  const items = views.org === 'donut' ? orgSlices(s) : orgBars(s);
  return (
    <DashSection title="1 · Organisation level" meta={snapshot.periodText ?? 'P&L, EBITDA, PAT and cash'} right={<ViewAs section="organisation level" value={views.org} onChange={(v) => setView('org', v)} />} className="flex h-full flex-col" flush>
      <div className="border-b border-line-soft px-4 py-3">
        <SectionChart kind={views.org} items={items} steps={views.org === 'line' ? orgSteps(s) : undefined} centre={views.org === 'donut' ? exact(s.revenue + s.otherIncome) : undefined} />
      </div>
      <div className="grid grid-cols-2 gap-2 border-b border-line-soft px-4 py-3">
        <Tile label="REVENUE" value={exact(k.revenue)} change={delta(k.revenue, prev?.revenue)} />
        <Tile label="EBITDA" value={exact(k.ebitda)} change={delta(k.ebitda, prev?.ebitda)} danger={k.ebitda < 0} />
        <Tile label="EBITDA %" value={pct(k.ebitdaPct, 2)} change={marginDelta} />
        <Tile label="PAT" value={exact(k.pat)} change={delta(k.pat, prev?.pat)} danger={k.pat < 0} />
        <Tile label="CASH & BANK" value={exact(k.cashClosing)} change={delta(k.cashClosing, prev?.cashClosing)} />
        <Tile label="PAT %" value={s.revenue ? pct(s.pat / s.revenue, 2) : '–'} />
      </div>
      <Table head={['Statement', monthLabel(snapshot.month), snapshot.previousPnl ? 'Change' : '']}>
        {orgStatementRows(snapshot).map((r) => {
          const change = r.before === null ? null : r.now - r.before;
          return (
            <tr key={r.label} className={r.total ? 'bg-surface-sunken/60' : undefined}>
              <Cell strong={r.total}>{r.label}</Cell>
              <Cell num strong={r.total}>
                {exact(r.now)}
              </Cell>
              <Cell num tone={change === null || Math.abs(change) < 0.005 ? undefined : change > 0 ? 'up' : 'down'}>
                {change === null ? '' : exactChange(change)}
              </Cell>
            </tr>
          );
        })}
      </Table>
    </DashSection>
  );
}

function ClientSection({ snapshot }: { snapshot: MisSnapshot }) {
  const { views, setView } = useMisViews();
  const revenue = hasClientRevenue(snapshot);
  const rows = clientRows(snapshot);
  const items = clientItems(snapshot, 8);
  const shown = rows.slice(0, 10);
  const sum = (f: (r: (typeof rows)[number]) => number | null) => rows.reduce((t, r) => t + (f(r) ?? 0), 0);
  const hasCost = rows.some((r) => r.cost !== null);
  const source = snapshot.clients?.source === 'zoho' ? 'Zoho Books' : snapshot.clients?.source === 'tally' ? 'Tally sales register' : null;
  return (
    <DashSection
      title={revenue ? '2 · Client level revenue' : '2 · Client level cost'}
      meta={revenue ? (hasCost ? `Revenue from ${source}, staff cost from entomo` : `Revenue from ${source}; upload entomo for staff cost`) : 'Staff cost from entomo; upload the sales file for revenue'}
      right={<ViewAs section="client level" value={views.clients} onChange={(v) => setView('clients', v)} />}
      className="flex h-full flex-col"
      flush
    >
      <div className="border-b border-line-soft px-4 py-3">
        <SectionChart kind={views.clients} items={items} centre={exact(sum((r) => (revenue ? r.revenue : r.cost)))} />
      </div>
      {rows.length ? (
        <Table head={revenue ? (hasCost ? ['Client', 'Revenue', 'Staff cost', 'Margin'] : ['Client', 'Revenue']) : ['Client', 'Hours', 'Staff cost']}>
          {shown.map((r) => (
            <tr key={r.customer}>
              <Cell>
                <span className="block max-w-[9.5rem] truncate" title={r.customer}>
                  {r.customer}
                </span>
              </Cell>
              {revenue ? (
                <>
                  <Cell num>{r.revenue === null ? '–' : exact(r.revenue)}</Cell>
                  {hasCost ? (
                    <>
                      <Cell num>{r.cost === null ? '–' : exact(r.cost)}</Cell>
                      <Cell num tone={r.margin !== null && r.margin < 0 ? 'down' : undefined}>
                        {r.margin === null ? '–' : exact(r.margin)}
                      </Cell>
                    </>
                  ) : null}
                </>
              ) : (
                <>
                  <Cell num>{r.hours === null ? '–' : `${r.hours} h`}</Cell>
                  <Cell num>{r.cost === null ? '–' : exact(r.cost)}</Cell>
                </>
              )}
            </tr>
          ))}
          <tr className="bg-surface-sunken/60">
            <Cell strong>{rows.length > shown.length ? `All ${rows.length} clients` : 'Total'}</Cell>
            {revenue ? (
              <>
                <Cell num strong>
                  {exact(sum((r) => r.revenue))}
                </Cell>
                {hasCost ? (
                  <>
                    <Cell num strong>
                      {exact(sum((r) => r.cost))}
                    </Cell>
                    <Cell num strong>
                      {exact(sum((r) => r.margin))}
                    </Cell>
                  </>
                ) : null}
              </>
            ) : (
              <>
                <Cell num strong>
                  {`${Math.round(sum((r) => r.hours) * 100) / 100} h`}
                </Cell>
                <Cell num strong>
                  {exact(sum((r) => r.cost))}
                </Cell>
              </>
            )}
          </tr>
        </Table>
      ) : (
        <p className="px-4 py-3 text-[13px] text-ink-muted">No client figures this month. Upload the entomo timesheet and the sales file above.</p>
      )}
    </DashSection>
  );
}

function LineSection({ snapshot, lineName }: { snapshot: MisSnapshot; lineName: (id: string) => string }) {
  const { views, setView } = useMisViews();
  const s = snapshot.statement;
  const split = lineSplit(snapshot);
  const salary = snapshot.salary;
  return (
    <DashSection title="3 · Service line revenue" meta="Revenue, cost and EBITDA per line" right={<ViewAs section="service line" value={views.lines} onChange={(v) => setView('lines', v)} />} className="flex h-full flex-col" flush>
      <div className="border-b border-line-soft px-4 py-3">
        <SectionChart kind={views.lines} items={lineItems(snapshot)} centre={exact(s.revenue)} />
      </div>
      <Table head={['Line', 'Revenue', 'Cost', 'EBITDA', '%']}>
        {split.map((l) => (
          <tr key={l.label}>
            <Cell>{l.label}</Cell>
            <Cell num>{exact(l.revenue)}</Cell>
            <Cell num>{exact(l.cost)}</Cell>
            <Cell num tone={l.ebitda < 0 ? 'down' : undefined}>
              {exact(l.ebitda)}
            </Cell>
            <Cell num>{pct(l.ebitdaPct, 2)}</Cell>
          </tr>
        ))}
        {Math.abs(s.unallocatedOverheads) >= 0.5 ? (
          <tr>
            <Cell>Unallocated corporate OH</Cell>
            <Cell num>{''}</Cell>
            <Cell num>{exact(s.unallocatedOverheads)}</Cell>
            <Cell num tone="down">
              {exact(-s.unallocatedOverheads)}
            </Cell>
            <Cell num>{''}</Cell>
          </tr>
        ) : null}
        <tr className="bg-surface-sunken/60">
          <Cell strong>Total</Cell>
          <Cell num strong>
            {exact(s.revenue)}
          </Cell>
          <Cell num strong>
            {exact(s.revenue - s.ebitda)}
          </Cell>
          <Cell num strong>
            {exact(s.ebitda)}
          </Cell>
          <Cell num strong>
            {pct(s.ebitdaPct, 2)}
          </Cell>
        </tr>
      </Table>
      <div className="flex flex-col gap-2 border-t border-line-soft px-4 py-3">
        <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted">Where each line&apos;s revenue goes</span>
        {split.map((l) => {
          const costShare = l.revenue > 0 ? Math.min(1, Math.max(0, l.cost / l.revenue)) : 1;
          return (
            <div key={l.label} className="flex flex-col gap-1">
              <div className="flex items-baseline gap-2 text-[12.5px]">
                <span className="min-w-0 flex-1 truncate text-ink">{l.label}</span>
                <span className="font-mono tabular-nums text-ink-muted">
                  {pct(l.revenue ? l.cost / l.revenue : null, 2)} cost · {pct(l.ebitdaPct, 2)} EBITDA
                </span>
              </div>
              <div className="flex h-2.5 overflow-hidden rounded-sm bg-surface-sunken" aria-hidden>
                <i className="bg-warning" style={{ width: `${costShare * 100}%` }} />
                <i className="flex-1 bg-positive" />
              </div>
            </div>
          );
        })}
        <details className="group mt-1 text-[12.5px]">
          <summary className="cursor-pointer text-ink-2">Cost breakdown and staff cost by line</summary>
          <Table head={['Line', 'Direct', 'Direct OH', 'Corp OH', 'Staff']}>
            {s.lines.map((l) => (
              <tr key={l.serviceLineId}>
                <Cell>{l.name}</Cell>
                <Cell num>{exact(l.direct)}</Cell>
                <Cell num>{exact(l.directOverheads)}</Cell>
                <Cell num>{exact(l.allocatedOverheads)}</Cell>
                <Cell num>{salary ? exact(salary.byLine[l.serviceLineId] ?? 0) : '–'}</Cell>
              </tr>
            ))}
            {salary && salary.byLine.unassigned ? (
              <tr>
                <Cell>{lineName('unassigned')}</Cell>
                <Cell num>{''}</Cell>
                <Cell num>{''}</Cell>
                <Cell num>{''}</Cell>
                <Cell num>{exact(salary.byLine.unassigned)}</Cell>
              </tr>
            ) : null}
          </Table>
        </details>
      </div>
    </DashSection>
  );
}

export function DashboardView({ snapshot, lineName }: { snapshot: MisSnapshot; lineName: (id: string) => string }) {
  return (
    <div className="grid items-stretch gap-3 xl:grid-cols-3">
      <OrgSection snapshot={snapshot} />
      <ClientSection snapshot={snapshot} />
      <LineSection snapshot={snapshot} lineName={lineName} />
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
  const snap = draft.data?.snapshot;
  const lineName = (id: string) => snap?.serviceLines.find((l) => l.id === id)?.name ?? (id === 'unassigned' ? 'No line yet' : id);
  return (
    <div className="flex flex-col gap-3">
      <DataCards bookId={bookId} month={month} staged={staged} onStagedChange={onStagedChange} onOpenMonth={onOpenMonth} />
      {snap && draft.data?.uploads.tb ? (
        <DashboardView snapshot={snap} lineName={lineName} />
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
