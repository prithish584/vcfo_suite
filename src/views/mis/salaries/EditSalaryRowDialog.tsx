'use client';

import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { SubmitBlockNote } from '@/components/ui/submit-block';
import { firstBlocker } from '@/lib/submit-block';
import { useMisActions, type TimesheetRowChange } from '@/hooks/use-mis';
import { STAFF_KIND_LABELS, type SalarySplit, type StaffKind } from '@/lib/mis/model';
import { toastError, toastSuccess } from '@/lib/toast-errors';
import { cn } from '@/lib/utils';
import { monthLabel } from '../format';
import { INPUT, LABEL } from '../ui';

/**
 * Edit one person's timesheet row without uploading the files again (owner, 3 Dec 2026): FTE or
 * consultant, the gross pay, and the hours on each client the month has. The total hours are the
 * sum of the client hours, as the server sets them. Only what was changed is sent, so a save of the
 * gross alone leaves the hours exactly as the file had them.
 *
 * The split holds each client's cost, not its hours, so the hours shown are cost ÷ cost per hour.
 * A person with no gross pay (or no timesheet hours) has no cost per hour, and their client hours
 * cannot be shown; the dialog says so, and typing hours then replaces the whole list.
 */

const round2 = (n: number) => Math.round(n * 100) / 100;

/** A typed amount: empty is null, anything that is not a number of zero or more is NaN. */
function amount(text: string): number | null {
  const t = text.trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? n : NaN;
}

export function EditSalaryRowDialog({ bookId, month, rowId, split, columns, onClose }: { bookId: string; month: string; rowId: string; split: SalarySplit; columns: string[]; onClose: () => void }) {
  const actions = useMisActions(bookId, month);
  const hoursKnown = split.costPerHour !== null || split.bookedHours === 0;
  const before = useMemo(() => {
    const hours: Record<string, string> = {};
    for (const c of columns) hours[c] = split.costPerHour && split.cost[c] ? String(round2(split.cost[c] / split.costPerHour)) : '';
    return { kind: split.kind, gross: split.gross ? String(split.gross) : '', hours };
  }, [split, columns]);
  const [kind, setKind] = useState<StaffKind>(before.kind);
  const [gross, setGross] = useState(before.gross);
  const [hours, setHours] = useState(before.hours);

  const hoursChanged = columns.some((c) => (amount(hours[c] ?? '') ?? 0) !== (amount(before.hours[c]) ?? 0));
  const grossChanged = (amount(gross) ?? 0) !== (amount(before.gross) ?? 0);
  const invalid = Number.isNaN(amount(gross)) || columns.some((c) => Number.isNaN(amount(hours[c] ?? '')));
  // Why Save is off, in form order; each reason moves to the box with the bad number. A dialog with
  // no change yet needs no line.
  const badHours = columns.findIndex((c) => Number.isNaN(amount(hours[c] ?? '')));
  const blocker = firstBlocker([
    { when: Number.isNaN(amount(gross)), reason: 'Enter a gross pay of 0 or more', to: 'edit-salary-gross' },
    { when: badHours >= 0, reason: `Fix the hours on ${columns[badHours] ?? 'a client'}`, to: `edit-salary-hours-${badHours}` },
  ]);
  const total = hoursKnown || hoursChanged ? round2(columns.reduce((sum, c) => sum + (amount(hours[c] ?? '') || 0), 0)) : split.bookedHours;
  const changed = kind !== before.kind || grossChanged || hoursChanged;

  const save = () => {
    const change: TimesheetRowChange = {};
    if (kind !== before.kind) change.kind = kind;
    if (grossChanged) change.gross = amount(gross);
    if (hoursChanged) change.hours = Object.fromEntries(columns.map((c) => [c, amount(hours[c] ?? '') ?? 0]));
    actions.editTimesheetRow.mutate(
      { rowId, change },
      {
        onSuccess: () => {
          toastSuccess(`${split.name} updated for ${monthLabel(month)}`);
          onClose();
        },
        onError: (e) => toastError('Could not save the change', e.message),
      },
    );
  };

  return (
    <Modal
      open
      onOpenChange={(open) => (open ? undefined : onClose())}
      title={`Edit ${split.name}`}
      sub={`${monthLabel(month)} · the change applies to this month only`}
      footer={
        <>
          <SubmitBlockNote id="edit-salary-why" blocker={blocker} className="mr-auto" />
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save} disabled={Boolean(blocker) || !changed || actions.editTimesheetRow.isPending} aria-describedby={blocker ? 'edit-salary-why' : undefined}>
            {actions.editTimesheetRow.isPending ? 'Saving…' : 'Save'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 text-[13px]">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={LABEL}>
            Type
            <select className={INPUT} value={kind} onChange={(e) => setKind(e.target.value as StaffKind)}>
              {(Object.keys(STAFF_KIND_LABELS) as StaffKind[]).map((k) => (
                <option key={k} value={k}>
                  {STAFF_KIND_LABELS[k]}
                </option>
              ))}
            </select>
          </label>
          <label className={LABEL}>
            Gross pay (₹)
            <input id="edit-salary-gross" className={cn(INPUT, 'text-right font-mono')} type="number" min={0} step="any" inputMode="decimal" value={gross} placeholder="0" onChange={(e) => setGross(e.target.value)} />
          </label>
        </div>

        <fieldset className="flex min-w-0 flex-col">
          <legend className="mb-1 text-[12.5px] font-medium text-ink-2">Hours per client</legend>
          {hoursKnown ? null : (
            <p className="mb-2 text-[12.5px] text-warning">
              {split.name} has {split.bookedHours} hours booked, but hours per client cannot be shown for a person with no cost per hour. Leave the list empty to keep them as they are. If you type any
              hours, the list replaces all of this person’s hours.
            </p>
          )}
          {columns.length ? (
            <ul className="flex max-h-[38vh] flex-col divide-y divide-line-soft overflow-y-auto rounded-md border border-line px-3">
              {columns.map((c, i) => (
                <li key={c} className="flex items-center gap-3 py-1.5">
                  <span className="min-w-0 flex-1 truncate text-ink" title={c}>
                    {c}
                  </span>
                  <input
                    id={`edit-salary-hours-${i}`}
                    className={cn(INPUT, 'w-28 flex-none text-right font-mono')}
                    type="number"
                    min={0}
                    step="any"
                    inputMode="decimal"
                    aria-label={`Hours on ${c}`}
                    value={hours[c] ?? ''}
                    placeholder="0"
                    onChange={(e) => setHours({ ...hours, [c]: e.target.value })}
                  />
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-ink-muted">This month has no client columns yet.</p>
          )}
          <p className="mt-2 flex items-center justify-between px-3 font-medium text-ink" aria-live="polite">
            <span>Total hours</span>
            <span className="font-mono" data-testid="edit-total-hours">
              {total}
            </span>
          </p>
          {invalid ? (
            <p role="alert" className="mt-1 text-[12.5px] text-danger">
              Enter numbers of zero or more.
            </p>
          ) : null}
        </fieldset>
      </div>
    </Modal>
  );
}
