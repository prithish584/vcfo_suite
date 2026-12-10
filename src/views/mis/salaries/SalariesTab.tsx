'use client';

import { useMemo, useState } from 'react';
import { Pencil } from 'lucide-react';
import { DashSection } from '@/components/dash/DashSection';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { Tag } from '@/components/ui/spectrum-chip';
import { SpectrumTabs } from '@/components/ui/spectrum-tabs';
import { useDraftMonth, useMisSetup } from '@/hooks/use-mis';
import { salaryColumns } from '@/lib/mis/salary-columns';
import { STAFF_KIND_LABELS, type SalarySplit } from '@/lib/mis/model';
import { EditSalaryRowDialog } from './EditSalaryRowDialog';
import { draftHoursWarning, FLAG_TEXT } from './flags';
import { hours, monthLabel, rupees } from '../format';

/**
 * The Salaries tab (docs/specs/mis/WIREFRAMES.md, section 5): the entomo split in the layout of the
 * cost-centre sheet — one row per person, one column per client — worked out by the app instead of
 * by formulas. Cost or hours, with each row's flags. People who do not manage the book see the
 * totals by customer only, never one person's pay.
 *
 * Each person is an FTE or a consultant. The book's manager can edit a stored row (the type, the
 * gross pay, the hours per client) from the pencil beside the name, so a correction does not need
 * the files uploaded again; a row changed that way carries an "Edited" mark.
 */

export function SalariesTab({ bookId, month }: { bookId: string; month: string }) {
  const draft = useDraftMonth(bookId, month);
  const setup = useMisSetup(bookId);
  const [view, setView] = useState<'cost' | 'hours'>('cost');
  const [editing, setEditing] = useState<string | null>(null);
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
  const canEdit = Boolean(draft.data?.manages);
  const consultants = (splits ?? []).filter((s) => s.kind === 'consultant').length;
  const kinds = splits ? `${splits.length - consultants} FTE · ${consultants} ${consultants === 1 ? 'consultant' : 'consultants'}` : null;
  const draftWarning = draftHoursWarning(draft.data?.uploads?.timesheet?.stats);
  const edited = splits?.find((s) => s.rowId !== null && s.rowId === editing);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3 text-[13.5px] text-ink-2">
        <span>
          {salary.employees} people{kinds ? ` (${kinds})` : ''} · {rupees(salary.gross)} gross · {hours(salary.hours)} · {hours(salary.billableHours)} on customers
        </span>
        {salary.unallocated ? <span className="text-warning">{rupees(salary.unallocated)} not on any client</span> : null}
        {splits ? (
          <SpectrumTabs
            className="ml-auto"
            label="Show"
            items={[
              { key: 'cost', label: 'Cost' },
              { key: 'hours', label: 'Hours' },
            ]}
            value={view}
            onChange={(k) => setView(k as 'cost' | 'hours')}
          />
        ) : null}
        {splits ? (
          <a download className="text-[12.5px] font-medium text-brand-text underline-offset-2 hover:underline" href={`/api/mis/books/${bookId}/export?kind=salaries&month=${month}`}>
            Excel, sheet layout
          </a>
        ) : null}
      </div>
      {draftWarning ? (
        <p role="status" className="-mt-2 text-[13px] text-warning">
          {draftWarning}
        </p>
      ) : null}

      {splits ? (
        <div className="overflow-x-auto rounded-lg border border-line bg-surface-raised">
          <table className="w-max min-w-full text-[13px]">
            <thead>
              <tr className="border-b border-line text-left text-[12px] font-semibold text-ink-muted">
                <th className="sticky left-0 bg-surface-raised px-3 py-2">Employee</th>
                <th className="px-3 py-2">Type</th>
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
                    {s.edited ? (
                      <Tag tone="prog" className="ml-2 h-[18px] px-1.5 text-[11px]">
                        Edited
                      </Tag>
                    ) : null}
                    {canEdit && s.rowId ? (
                      <Button size="iconSm" variant="quiet" className="ml-1 align-middle" aria-label={`Edit ${s.name}`} title="Edit type, gross pay and hours" onClick={() => setEditing(s.rowId)}>
                        <Pencil strokeWidth={1.6} aria-hidden />
                      </Button>
                    ) : null}
                  </td>
                  <td className="px-3 py-1.5">{STAFF_KIND_LABELS[s.kind] ?? STAFF_KIND_LABELS.fte}</td>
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

      {edited?.rowId ? <EditSalaryRowDialog key={edited.rowId} bookId={bookId} month={month} rowId={edited.rowId} split={edited} columns={columns} onClose={() => setEditing(null)} /> : null}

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
