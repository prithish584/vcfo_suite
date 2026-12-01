'use client';

import { useState } from 'react';
import { DashSection } from '@/components/dash/DashSection';
import { Button } from '@/components/ui/button';
import { useAssignServiceLines } from '@/hooks/use-mis-lines';
import type { ServiceLine } from '@/lib/mis/model';
import type { EmployeeDto } from '@/lib/mis/wire';
import { toastError, toastSuccess } from '@/lib/toast-errors';
import { monthLabel } from '../format';
import { INPUT } from '../ui';
import { guessLine, lineLabel } from './lines';

type RowPick = { serviceLineId?: string; subLine?: string };

/**
 * "Service line needed" (owner, 1 Dec 2026): every active person with no service line, one row
 * each, so the lines the "Sevice Line Alloc" sheet cannot give are asked for once. The sheet's
 * category is shown as a hint, and the line is preselected when the category names one. Save all
 * gives every row that has a line that line from the month on screen.
 */
export function LineNeededCard({ bookId, month, people, lines }: { bookId: string; month: string; people: EmployeeDto[]; lines: ServiceLine[] }) {
  const assign = useAssignServiceLines(bookId, month);
  const [picks, setPicks] = useState<Record<string, RowPick>>({});
  const lineOf = (e: EmployeeDto) => picks[e.id]?.serviceLineId ?? guessLine(e.category, lines) ?? '';
  const subLineOf = (e: EmployeeDto) => picks[e.id]?.subLine ?? e.subLine ?? '';
  const pick = (id: string, change: RowPick) => setPicks((p) => ({ ...p, [id]: { ...p[id], ...change } }));
  const filled = people.filter((e) => lineOf(e));

  const saveAll = () =>
    assign.mutate(
      filled.map((e) => ({ id: e.id, name: e.name, serviceLineId: lineOf(e), subLine: subLineOf(e).trim() || null })),
      {
        onSuccess: ({ saved, failed }) => {
          if (saved) toastSuccess(saved === 1 ? '1 person has a service line now' : `${saved} people have a service line now`, `From ${monthLabel(month)}.`);
          if (failed.length) toastError('Some lines were not saved', failed.map((f) => `${f.name}: ${f.message}`).join(' · '));
        },
        onError: (err) => toastError('Could not save the lines', err.message),
      },
    );

  return (
    <DashSection
      title="Service line needed"
      meta={people.length === 1 ? '1 person' : `${people.length} people`}
      right={
        <Button size="sm" disabled={!filled.length || assign.isPending} onClick={saveAll}>
          Save all
        </Button>
      }
    >
      <p className="text-[13px] text-ink-2">
        These people have no service line yet. Pick one for each; it applies from {monthLabel(month)}. Rows left on &ldquo;Pick a line&rdquo; stay here.
      </p>
      <ul className="mt-3 flex flex-col divide-y divide-line-soft" aria-label="People who need a service line">
        {people.map((e) => (
          <li key={e.id} className="grid gap-2 py-2.5 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)] sm:items-center">
            <div className="min-w-0">
              <p className="truncate font-medium text-ink">{e.name}</p>
              <p className="truncate text-[12.5px] text-ink-muted">
                <span className="font-mono">{e.code ?? '–'}</span> · {e.department ?? 'No department'}
                {e.category ? <> · Sheet says &ldquo;{e.category}&rdquo;</> : null}
              </p>
            </div>
            <select aria-label={`Service line for ${e.name}`} className={INPUT} value={lineOf(e)} onChange={(ev) => pick(e.id, { serviceLineId: ev.target.value })}>
              <option value="">Pick a line</option>
              {lines.map((l) => (
                <option key={l.id} value={l.id}>
                  {lineLabel(l)}
                </option>
              ))}
            </select>
            <input aria-label={`Sub-line for ${e.name}`} placeholder="Sub-line (optional)" className={INPUT} value={subLineOf(e)} onChange={(ev) => pick(e.id, { subLine: ev.target.value })} />
          </li>
        ))}
      </ul>
    </DashSection>
  );
}
