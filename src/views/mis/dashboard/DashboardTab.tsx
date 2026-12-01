'use client';

import { DashDonutChart, DashProfitLine } from '@/components/charts';
import { DashDataTable, type DashColumn } from '@/components/dash/DashDataTable';
import { DashSection } from '@/components/dash/DashSection';
import { StatCard } from '@/components/dash/StatCard';
import { useDraftMonth } from '@/hooks/use-mis';
import type { LineRow, MisSnapshot } from '@/lib/mis/model';
import { monthLabel, pct, rupees, short } from '../format';
import { DataStrip } from '../uploads/DataStrip';
import { CfoNotesCard } from './CfoNotesCard';
import { ChecksPanel } from './ChecksPanel';
import { OhAllocCard } from './OhAllocCard';

/**
 * The Dashboard tab (docs/specs/mis/WIREFRAMES.md, section 1). The month's files come first, in the
 * "Data for <month>" strip (owner, 1 Dec 2026; there is no separate Uploads tab). Everything below
 * it comes from one snapshot: the draft month as it stands, or a published version when one is
 * shown. KPI tiles on one row, revenue by service line and revenue down to PAT two-up, the
 * service-line table at full width, customers and staff cost two-up, then OH %, the checks and the
 * CFO notes side by side on wide screens. The layout is kept tight so the month fits on one screen.
 */

type Row = { key: string; name: string; revenue: number | null; direct: number | null; directOh: number | null; corpOh: number | null; ebitda: number; pct: number | null; total?: boolean };

function lineRows(s: MisSnapshot): Row[] {
  const st = s.statement;
  const rows: Row[] = st.lines.map((l: LineRow) => ({
    key: l.serviceLineId,
    name: l.name,
    revenue: l.revenue,
    direct: l.direct,
    directOh: l.directOverheads,
    corpOh: l.allocatedOverheads,
    ebitda: l.ebitda,
    pct: l.ebitdaPct,
  }));
  if (Math.abs(st.unallocatedOverheads) >= 0.5) {
    rows.push({ key: 'unalloc', name: 'Unallocated corporate OH', revenue: null, direct: null, directOh: null, corpOh: st.unallocatedOverheads, ebitda: -st.unallocatedOverheads, pct: null });
  }
  rows.push({
    key: 'total',
    name: 'Total',
    revenue: st.revenue,
    direct: st.direct,
    directOh: st.directOverheads,
    corpOh: st.corporateOverheads,
    ebitda: st.ebitda,
    pct: st.ebitdaPct,
    total: true,
  });
  return rows;
}

const money = (n: number | null) => (n === null ? '' : rupees(n));
const bold = (r: Row, v: string) => (r.total ? <strong>{v}</strong> : v);

const COLUMNS: Array<DashColumn<Row>> = [
  { key: 'name', header: 'Service line', width: 'minmax(0,1.4fr)', render: (r) => bold(r, r.name) },
  { key: 'rev', header: 'Revenue', width: 'minmax(0,1fr)', align: 'right', mono: true, render: (r) => bold(r, money(r.revenue)) },
  { key: 'dc', header: 'Direct costs', width: 'minmax(0,1fr)', align: 'right', mono: true, render: (r) => bold(r, money(r.direct)) },
  { key: 'doh', header: 'Direct OH', width: 'minmax(0,1fr)', align: 'right', mono: true, render: (r) => bold(r, money(r.directOh)) },
  { key: 'coh', header: 'Corporate OH', width: 'minmax(0,1fr)', align: 'right', mono: true, render: (r) => bold(r, money(r.corpOh)) },
  {
    key: 'eb',
    header: 'EBITDA',
    width: 'minmax(0,1fr)',
    align: 'right',
    mono: true,
    render: (r) => <span className={r.ebitda < 0 ? 'text-danger' : undefined}>{bold(r, rupees(r.ebitda))}</span>,
  },
  { key: 'pct', header: 'EBITDA %', width: '6rem', align: 'right', mono: true, render: (r) => <span className={(r.pct ?? 0) < 0 ? 'text-danger' : undefined}>{pct(r.pct)}</span> },
];

function delta(now: number, before: number | undefined | null): { value: number; label: string } | undefined {
  if (before === undefined || before === null || before === 0) return undefined;
  return { value: Math.round(((now - before) / Math.abs(before)) * 100), label: '%' };
}

/** The KPI tiles are a little tighter than the default StatCard so all five sit on one row. */
const TILE = 'px-3 py-2.5';

export function DashboardView({ snapshot, lineName }: { snapshot: MisSnapshot; lineName: (id: string) => string }) {
  const s = snapshot.statement;
  const k = snapshot.kpis;
  const prev = k.previous;
  const marginDelta = prev && k.ebitdaPct !== null && prev.ebitdaPct !== null ? { value: Math.round((k.ebitdaPct - prev.ebitdaPct) * 1000) / 10, label: 'pts' } : undefined;
  const salary = snapshot.salary;

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
        <StatCard className={TILE} label="REVENUE" value={short(k.revenue)} delta={delta(k.revenue, prev?.revenue)} />
        <StatCard className={TILE} label="EBITDA" value={short(k.ebitda)} delta={delta(k.ebitda, prev?.ebitda)} tone={k.ebitda < 0 ? 'danger' : 'positive'} />
        <StatCard className={TILE} label="EBITDA %" value={pct(k.ebitdaPct)} delta={marginDelta} />
        <StatCard className={TILE} label="PAT" value={short(k.pat)} delta={delta(k.pat, prev?.pat)} />
        <StatCard className={TILE} label="CASH & BANK" value={short(k.cashClosing)} delta={delta(k.cashClosing, prev?.cashClosing)} />
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <DashSection title="Revenue by service line" className="flex flex-col" bodyClassName="flex flex-1 flex-col justify-center">
          <DashDonutChart items={s.lines.map((l) => ({ label: l.name, value: l.revenue }))} valueFormatter={short} />
        </DashSection>
        <DashSection title="Revenue to profit" meta={snapshot.periodText ?? undefined}>
          <DashProfitLine
            valueFormatter={(v) => short(v)}
            steps={[
              { label: 'Revenue', value: s.revenue, kind: 'total' },
              { label: 'Direct', value: -s.direct, kind: 'delta' },
              { label: 'Overheads', value: -(s.directOverheads + s.corporateOverheads), kind: 'delta' },
              { label: 'EBITDA', value: s.ebitda, kind: 'total' },
              { label: 'Other income', value: s.otherIncome, kind: 'delta' },
              { label: 'Dep + Int', value: -(s.depreciation + s.interest), kind: 'delta' },
              { label: 'Tax', value: -s.tax, kind: 'delta' },
              { label: 'PAT', value: s.pat, kind: 'total' },
            ]}
          />
        </DashSection>
      </div>

      <DashSection title="Service lines" meta={`Gross contribution ${rupees(s.grossContribution)}`} flush>
        <DashDataTable columns={COLUMNS} rows={lineRows(snapshot)} rowKey={(r) => r.key} bare />
      </DashSection>

      {salary ? (
        <div className="grid gap-3 md:grid-cols-2">
          <DashSection title="Customers" meta="Staff cost from entomo">
            <ul className="flex flex-col divide-y divide-line-soft">
              {salary.customers.slice(0, 10).map((c) => {
                const top = salary.customers[0]?.cost || 1;
                return (
                  <li key={`${c.kind}-${c.customer}`} className="grid grid-cols-[minmax(0,1fr)_5rem_7rem] items-center gap-2 py-1.5 text-[13px]">
                    <span className="min-w-0 truncate text-ink">
                      {c.customer}
                      {c.kind !== 'customer' ? <span className="ml-1 text-ink-muted">({c.kind === 'internal' ? 'overhead' : 'pre-sales'})</span> : null}
                    </span>
                    <span className="text-right font-mono text-ink-muted">{Math.round(c.hours)} h</span>
                    <span className="flex items-center justify-end gap-2 font-mono">
                      <i className="h-1.5 rounded bg-brand" style={{ width: `${Math.max(4, (c.cost / top) * 40)}px` }} aria-hidden />
                      {short(c.cost)}
                    </span>
                  </li>
                );
              })}
            </ul>
          </DashSection>
          <DashSection title="Staff cost by service line" className="flex flex-col" bodyClassName="flex flex-1 flex-col justify-center">
            <DashDonutChart items={Object.entries(salary.byLine).map(([id, v]) => ({ label: lineName(id), value: v }))} valueFormatter={short} />
          </DashSection>
        </div>
      ) : null}
    </div>
  );
}

export function DashboardTab({ bookId, month, onOpenMonth }: { bookId: string; month: string; onOpenMonth: (month: string) => void }) {
  const draft = useDraftMonth(bookId, month);
  const snap = draft.data?.snapshot;
  const lineName = (id: string) => snap?.serviceLines.find((l) => l.id === id)?.name ?? (id === 'unassigned' ? 'No line yet' : id);
  return (
    <div className="flex flex-col gap-3">
      <DataStrip bookId={bookId} month={month} onOpenMonth={onOpenMonth} />
      {snap && draft.data?.uploads.tb ? (
        <DashboardView snapshot={snap} lineName={lineName} />
      ) : draft.isLoading ? null : (
        <p className="px-1 text-[13px] text-ink-muted">No trial balance applied for {monthLabel(month)} yet. Upload Tally above to see the figures.</p>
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
