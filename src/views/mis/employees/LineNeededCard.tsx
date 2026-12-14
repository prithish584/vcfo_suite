'use client';

import { useId, useState } from 'react';
import { DashSection } from '@/components/dash/DashSection';
import { Button } from '@/components/ui/button';
import { SubmitBlockNote } from '@/components/ui/submit-block';
import { firstBlocker } from '@/lib/submit-block';
import { useAssignServiceLines } from '@/hooks/use-mis-lines';
import type { ServiceLine } from '@/lib/mis/model';
import type { EmployeeDto } from '@/lib/mis/wire';
import { toastError, toastSuccess } from '@/lib/toast-errors';
import { monthLabel } from '../format';
import { INPUT } from '../ui';
import { guessLine } from './lines';
import { LineOptions } from './LineOptions';

type RowPick = { serviceLineId?: string; subLine?: string };

/**
 * "Service line needed" (owner, 1 Dec 2026): every active person with no service line, so the lines
 * the "Sevice Line Alloc" sheet cannot give are asked for once. People are grouped by what the sheet
 * says ("Client management", "Management" …): one picker per group with "Apply to all" sets everyone
 * in it, and each person can still be changed on their own compact row. The line is preselected
 * when the category names one. Save all gives every row that has a line that line from the month
 * on screen.
 */

const NO_CATEGORY = 'No category in the sheet';

export function LineNeededCard({ bookId, month, people, lines }: { bookId: string; month: string; people: EmployeeDto[]; lines: ServiceLine[] }) {
  const assign = useAssignServiceLines(bookId, month);
  const [picks, setPicks] = useState<Record<string, RowPick>>({});
  const [groupLine, setGroupLine] = useState<Record<string, string>>({});
  const lineOf = (e: EmployeeDto) => picks[e.id]?.serviceLineId ?? guessLine(e.category, lines) ?? '';
  const subLineOf = (e: EmployeeDto) => picks[e.id]?.subLine ?? e.subLine ?? '';
  const pick = (id: string, change: RowPick) => setPicks((p) => ({ ...p, [id]: { ...p[id], ...change } }));
  const filled = people.filter((e) => lineOf(e));
  const baseId = useId();
  const lineId = (id: string) => `${baseId}-line-${id}`;
  // Why Save all is off: nobody has a line picked. The reason moves to the first person's picker.
  const blocker = firstBlocker([{ when: !filled.length, reason: 'Pick a line for someone', to: people[0] ? lineId(people[0].id) : undefined }]);

  const groups = new Map<string, EmployeeDto[]>();
  for (const e of people) {
    const key = e.category?.trim() || NO_CATEGORY;
    groups.set(key, [...(groups.get(key) ?? []), e]);
  }
  const applyGroup = (members: EmployeeDto[], lineId: string) =>
    setPicks((p) => {
      const next = { ...p };
      for (const e of members) next[e.id] = { ...next[e.id], serviceLineId: lineId };
      return next;
    });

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

  const options = (
    <>
      <option value="">Pick a line</option>
      <LineOptions lines={lines} />
    </>
  );
  const SMALL = `${INPUT.replace('h-control-md', 'h-control-sm')} text-[13px]`;

  return (
    <DashSection
      title="Service line needed"
      meta={`${people.length === 1 ? '1 person' : `${people.length} people`} · ${filled.length} picked`}
      right={
        <span className="flex flex-wrap items-center justify-end gap-2">
          <SubmitBlockNote id={`${baseId}-why`} blocker={blocker} />
          <Button size="sm" disabled={Boolean(blocker) || assign.isPending} onClick={saveAll} aria-describedby={blocker ? `${baseId}-why` : undefined}>
            Save all
          </Button>
        </span>
      }
    >
      <p className="text-[13px] text-ink-2">
        Pick a line for each group, or for one person. It applies from {monthLabel(month)}; anyone left on &ldquo;Pick a line&rdquo; stays here.
      </p>
      <ul className="mt-3 flex flex-col gap-3" aria-label="People who need a service line">
        {[...groups.entries()].map(([category, members]) => (
          <li key={category} aria-label={`Sheet says ${category}`} className="rounded-md border border-line">
            <div className="flex flex-wrap items-center gap-2 border-b border-line-soft bg-surface-sunken px-3 py-2">
              <p className="min-w-0 flex-1 text-[13px] text-ink">
                <span className="font-medium">{category === NO_CATEGORY ? category : `Sheet says \u201c${category}\u201d`}</span>
                <span className="text-ink-muted"> · {members.length === 1 ? '1 person' : `${members.length} people`}</span>
              </p>
              <select
                aria-label={`Service line for everyone in ${category}`}
                className={`${SMALL.replace('w-full', '')} w-56 shrink-0`}
                value={groupLine[category] ?? ''}
                onChange={(ev) => setGroupLine((g) => ({ ...g, [category]: ev.target.value }))}
              >
                {options}
              </select>
              <Button size="sm" variant="secondary" disabled={!groupLine[category]} onClick={() => applyGroup(members, groupLine[category])}>
                Apply to all {members.length}
              </Button>
            </div>
            <ul className="flex flex-col divide-y divide-line-soft" aria-label={`People the sheet calls ${category}`}>
              {members.map((e) => (
                <li key={e.id} className="grid items-center gap-2 px-3 py-1.5 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,0.8fr)_minmax(0,1fr)_minmax(0,0.9fr)]">
                  <p className="min-w-0 truncate text-[13.5px] text-ink">
                    <span className="mr-2 font-mono text-[12px] text-ink-muted">{e.code ?? '–'}</span>
                    {e.name}
                  </p>
                  <p className="truncate text-[12.5px] text-ink-muted">{e.department ?? 'No department'}</p>
                  <select id={lineId(e.id)} aria-label={`Service line for ${e.name}`} className={SMALL} value={lineOf(e)} onChange={(ev) => pick(e.id, { serviceLineId: ev.target.value })}>
                    {options}
                  </select>
                  <input aria-label={`Sub-line for ${e.name}`} placeholder="Sub-line (optional)" className={SMALL} value={subLineOf(e)} onChange={(ev) => pick(e.id, { subLine: ev.target.value })} />
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </DashSection>
  );
}
