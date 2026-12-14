'use client';

import { useId, useState } from 'react';
import { DashSection } from '@/components/dash/DashSection';
import { Button } from '@/components/ui/button';
import { SubmitBlockNote } from '@/components/ui/submit-block';
import { firstBlocker } from '@/lib/submit-block';
import { useMisActions } from '@/hooks/use-mis';
import type { ServiceLine, TimesheetRow } from '@/lib/mis/model';
import { toastError, toastSuccess } from '@/lib/toast-errors';
import { monthLabel, rupees } from '../format';
import { INPUT, LABEL } from '../ui';
import { LineOptions } from '../employees/LineOptions';

/**
 * A person in the timesheet who is not in the employee master (wireframe 3). Set up once: ID,
 * department, service line, sub-line and the month it starts. The name as it appeared is kept as an
 * alias so next month's upload matches without asking.
 */
export function NewEmployeeCard({ bookId, month, rows, serviceLines }: { bookId: string; month: string; rows: TimesheetRow[]; serviceLines: ServiceLine[] }) {
  const actions = useMisActions(bookId, month);
  const row = rows[0];
  const [form, setForm] = useState({ code: '', name: row.rawName, department: '', serviceLineId: '', subLine: '' });
  const baseId = useId();
  // Why Save is off; the reason moves to the name box.
  const blocker = firstBlocker([{ when: !form.name.trim(), reason: 'Enter the name in the master', to: `${baseId}-name` }]);
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const save = () =>
    actions.createEmployee.mutate(
      {
        code: form.code.trim() || row.rawCode,
        name: form.name.trim(),
        department: form.department.trim() || null,
        serviceLineId: form.serviceLineId || null,
        subLine: form.subLine.trim() || null,
        fromMonth: month,
        seenAs: row.rawName,
      },
      {
        onSuccess: () => {
          toastSuccess(`${form.name.trim()} set up`);
          const next = rows[1];
          setForm({ code: '', name: next?.rawName ?? '', department: '', serviceLineId: '', subLine: '' });
        },
        onError: (e) => toastError('Could not set up the employee', e.message),
      },
    );
  return (
    <DashSection title="New employee found" meta={`${rows.length} to set up`}>
      <p className="text-[13.5px] text-ink-2">
        From entomo: <strong className="text-ink">{row.rawName}</strong> · Gross {rupees(row.gross)} · {row.timesheetHours ?? 0} h
      </p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className={LABEL}>
          Employee ID
          <input className={INPUT} value={form.code} placeholder={row.rawCode ?? ''} onChange={set('code')} />
        </label>
        <label className={LABEL}>
          Name in the master
          <input id={`${baseId}-name`} className={INPUT} value={form.name} onChange={set('name')} />
        </label>
        <label className={LABEL}>
          Department
          <input className={INPUT} value={form.department} placeholder="HR, Sales, Operations…" onChange={set('department')} />
        </label>
        <label className={LABEL}>
          Service line
          <select className={INPUT} value={form.serviceLineId} onChange={set('serviceLineId')}>
            <option value="">Not decided yet</option>
            <LineOptions lines={serviceLines} />
          </select>
        </label>
        <label className={LABEL}>
          Sub-line
          <input className={INPUT} value={form.subLine} placeholder="HR Ops, IT and Admin…" onChange={set('subLine')} />
        </label>
        <p className="self-end text-[12.5px] text-ink-muted">From {monthLabel(month)}. The name &ldquo;{row.rawName}&rdquo; is remembered for future uploads.</p>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Button disabled={Boolean(blocker) || actions.createEmployee.isPending} onClick={save} aria-describedby={blocker ? `${baseId}-why` : undefined}>
          Save{rows.length > 1 ? ', next' : ''}
        </Button>
        <SubmitBlockNote id={`${baseId}-why`} blocker={blocker} />
      </div>
    </DashSection>
  );
}
