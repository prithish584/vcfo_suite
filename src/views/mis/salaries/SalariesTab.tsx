'use client';

import { useMemo, useState } from 'react';
import { DashSection } from '@/components/dash/DashSection';
import { EmptyState } from '@/components/ui/empty-state';
import { SpectrumTabs } from '@/components/ui/spectrum-tabs';
import { useDraftMonth, useMisSetup } from '@/hooks/use-mis';
import { salaryColumns } from '@/lib/mis/salary-columns';
import type { SalarySplit } from '@/lib/mis/model';
import { FLAG_TEXT } from './flags';
import { hours, monthLabel, rupees } from '../format';

/**
 * The Salaries tab (docs/specs/mis/WIREFRAMES.md, section 5): the entomo split in the layout of the
 * cost-centre sheet — one row per person, one column per client — worked out by the app instead of
 * by formulas. Cost or hours, with each row's flags. People who do not manage the book see the
 * totals by customer only, never one person's pay.
 */


export function SalariesTab({ bookId, month }: { bookId: string; month: string }) {
  const draft = useDraftMonth(bookId, month);
  const setup = useMisSetup(bookId);
  const [view, setView] = useState<'cost' | 'hours'>('cost');
  const salary = draft.data?.snapshot.salary ?? null;
  const splits = draft.data?.splits ?? null;
  const lineName = (id: string | null) => {
    const line = setup.data?.serviceLines.find((l) => l.id === id);
    return line ? line.name?.trim() || line.code : '–';
  };

  const columns = useMemo(() => salaryColumns(splits ?? []), [splits]);

  if (draft.isLoading) return null;
  if (!salary) return <EmptyState title={`No entomo report applied for ${monthLabel(month)}. Upload it on the Uploads tab.`} />;

  const cell = (s: SalarySplit, c: string) => {
    const cost = s.cost[c];
    if (!cost) return '';
    return view === 'cost' ? rupees(cost) : s.costPerHour ? String(Math.round((cost / s.costPerHour) * 100) / 100) : '';
  };
  const flagged = (splits ?? []).filter((s) => s.flags.length);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3 text-[13.5px] text-ink-2">
        <span>
          {salary.employees} people · {rupees(salary.gross)} gross · {hours(salary.hours)} · {hours(salary.billableHours)} on customers
        </span>
        {salary.unallocated ? <span className="text-warning">{rupees(salary.unallocated)} not on any client</span> : null}
        {splits ? <SpectrumTabs className="ml-auto" label="Show" items={[{ key: 'cost', label: 'Cost' }, { key: 'hours', label: 'Hours' }]} value={view} onChange={(k) => setView(k as 'cost' | 'hours')} /> : null}
        {splits ? (
          <a className="text-[12.5px] font-medium text-brand-text underline-offset-2 hover:underline" href={`/api/mis/books/${bookId}/export?kind=salaries&month=${month}`}>
            Excel, sheet layout
          </a>
        ) : null}
      </div>

      {splits ? (
        <div className="overflow-x-auto rounded-lg border border-line bg-surface-raised">
          <table className="w-max min-w-full text-[13px]">
            <thead>
              <tr className="border-b border-line text-left text-[12px] font-semibold text-ink-muted">
                <th className="sticky left-0 bg-surface-raised px-3 py-2">Employee</th>
                <th className="px-3 py-2">Line</th>
                <th className="px-3 py-2 text-right">Gross</th>
                <th className="px-3 py-2 text-right">Hours</th>
                <th className="px-3 py-2 text-right">₹/hr</th>
                {columns.map((c) => (
                  <th key={c} className="px-3 py-2 text-right">
                    {c}
                  </th>
                ))}
                <th className="px-3 py-2 text-right">Not on a client</th>
              </tr>
            </thead>
            <tbody>
              {splits.map((s, i) => (
                <tr key={`${s.employeeId ?? s.name}-${i}`} className="border-b border-line-soft last:border-0">
                  <td className="sticky left-0 bg-surface-raised px-3 py-1.5 font-medium text-ink">
                    {s.flags.length ? (
                      <span className="mr-1 text-warning" title={s.flags.map((f) => FLAG_TEXT[f]).join('; ')}>
                        !
                      </span>
                    ) : null}
                    {s.name}
                  </td>
                  <td className="px-3 py-1.5">{lineName(s.serviceLineId)}</td>
                  <td className="px-3 py-1.5 text-right font-mono">{rupees(s.gross)}</td>
                  <td className="px-3 py-1.5 text-right font-mono">{s.timesheetHours}</td>
                  <td className="px-3 py-1.5 text-right font-mono">{s.costPerHour ? rupees(s.costPerHour, true) : '–'}</td>
                  {columns.map((c) => (
                    <td key={c} className="px-3 py-1.5 text-right font-mono">
                      {cell(s, c)}
                    </td>
                  ))}
                  <td className="px-3 py-1.5 text-right font-mono">{s.unallocated ? rupees(s.unallocated) : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {flagged.length ? (
        <DashSection title="Flags" meta={`${flagged.length} people`}>
          <ul className="flex flex-col gap-1 text-[13.5px]">
            {flagged.map((s, i) => (
              <li key={`${s.name}-${i}`}>
                <strong className="text-ink">{s.name}</strong>: {s.flags.map((f) => FLAG_TEXT[f]).join('; ')}
                {s.unallocated ? ` — ${rupees(s.unallocated)} goes to "not on a client"` : ''}
              </li>
            ))}
          </ul>
        </DashSection>
      ) : null}

      <DashSection title="By customer" meta={splits ? undefined : 'Totals only'}>
        <ul className="flex flex-col divide-y divide-line-soft">
          {salary.customers.map((c) => (
            <li key={`${c.kind}-${c.customer}`} className="flex items-center gap-3 py-1.5 text-[13.5px]">
              <span className="min-w-0 flex-1 truncate text-ink">{c.customer}</span>
              {c.kind !== 'customer' ? <span className="text-[12px] text-ink-muted">{c.kind === 'internal' ? 'internal' : 'pre-sales'}</span> : null}
              <span className="w-24 text-right font-mono">{hours(c.hours)}</span>
              <span className="w-32 text-right font-mono">{rupees(c.cost)}</span>
            </li>
          ))}
        </ul>
      </DashSection>
    </div>
  );
}
