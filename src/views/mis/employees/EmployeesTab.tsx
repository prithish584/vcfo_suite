'use client';

import { useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ListOrdered, Plus, Upload, X } from 'lucide-react';
import { DashDataTable, type DashColumn } from '@/components/dash/DashDataTable';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { FilterSelect } from '@/components/ui/native-select';
import { Chip } from '@/components/ui/spectrum-chip';
import { SubmitBlockNote } from '@/components/ui/submit-block';
import { firstBlocker } from '@/lib/submit-block';
import { misKeys, useDraftMonth, useMisActions, useMisEmployees, useMisSetup } from '@/hooks/use-mis';
import type { ServiceLine } from '@/lib/mis/model';
import type { EmployeeDto } from '@/lib/mis/wire';
import { toastError, toastSuccess } from '@/lib/toast-errors';
import { monthLabel } from '../format';
import { INPUT, LABEL } from '../ui';
import { LineNeededCard } from './LineNeededCard';
import { lineLabel } from './lines';
import { ServiceLinesDialog } from './ServiceLinesDialog';
import { LineOptions } from './LineOptions';

/**
 * The Employees tab (docs/specs/mis/WIREFRAMES.md, section 4): the employee master that replaces the
 * hand-kept "Sevice Line Alloc" sheet. Each person's department and service line are entered once;
 * a move to another line asks from which month, so earlier months keep the old line. Importing the
 * sheet brings the list in line with it: new people are added, changes are recorded, and anyone not
 * in the sheet is marked as left (owner, 1 Dec 2026). People who left sit in their own group behind
 * "Show people who left". The sheet gives no service line for a new person, so every active person
 * without one is asked for in the "Service line needed" card at the top, and the lines themselves are
 * named once in the Service lines dialog (owner, 1 Dec 2026).
 */
export function EmployeesTab({ bookId, month }: { bookId: string; month: string }) {
  const employees = useMisEmployees(bookId);
  const setup = useMisSetup(bookId);
  const draft = useDraftMonth(bookId, month);
  const actions = useMisActions(bookId, month);
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const [line, setLine] = useState('');
  const [dept, setDept] = useState('');
  const [editing, setEditing] = useState<EmployeeDto | 'new' | null>(null);
  const [showLeft, setShowLeft] = useState(false);
  const [editingLines, setEditingLines] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const lines = setup.data?.serviceLines ?? [];
  const lineName = (id: string | null) => lineLabel(lines.find((l) => l.id === id));
  const all = useMemo(() => employees.data ?? [], [employees.data]);
  const needLine = all.filter((e) => e.active && !e.serviceLineId);
  const depts = useMemo(() => [...new Set(all.map((e) => e.department).filter(Boolean) as string[])].sort(), [all]);
  const matches = all.filter(
    (e) =>
      (!q || `${e.name} ${e.code ?? ''} ${e.aliases.join(' ')}`.toLowerCase().includes(q.toLowerCase())) &&
      (!line || (line === 'none' ? !e.serviceLineId : e.serviceLineId === line)) &&
      (!dept || e.department === dept),
  );
  const shown = matches.filter((e) => e.active);
  const leftPeople = matches.filter((e) => !e.active);

  const columns: Array<DashColumn<EmployeeDto>> = [
    { key: 'code', header: 'ID', width: '6rem', mono: true, render: (e) => e.code ?? '–' },
    {
      key: 'name',
      header: 'Name',
      width: 'minmax(0,1.4fr)',
      render: (e) => (
        <button type="button" className="truncate text-left font-medium text-brand-text hover:underline" onClick={() => setEditing(e)}>
          {e.name}
        </button>
      ),
    },
    { key: 'dept', header: 'Department', width: 'minmax(0,1fr)', render: (e) => e.department ?? '–' },
    { key: 'line', header: 'Service line', width: 'minmax(0,1fr)', render: (e) => lineName(e.serviceLineId) ?? <span className="text-ink-muted">{e.category ?? 'Not set'}</span> },
    { key: 'sub', header: 'Sub-line', width: 'minmax(0,1fr)', render: (e) => e.subLine ?? '–' },
    { key: 'status', header: 'Status', width: '7.5rem', render: (e) => (e.active ? <Chip tone="ok">Active</Chip> : <Chip tone="idle">{`Left ${e.leftMonth ? monthLabel(e.leftMonth.slice(0, 7)) : ''}`}</Chip>) },
  ];

  return (
    <div className="flex flex-col gap-3">
      {needLine.length && setup.data ? <LineNeededCard bookId={bookId} month={month} people={needLine} lines={lines} /> : null}

      <div className="flex flex-wrap items-center gap-2">
        <input aria-label="Search employees" placeholder="Search name, ID or alias" className={`${INPUT} max-w-xs`} value={q} onChange={(e) => setQ(e.target.value)} />
        <FilterSelect aria-label="Service line" value={line} onChange={(e) => setLine(e.target.value)} options={[{ value: '', label: 'All lines' }, ...lines.map((l) => ({ value: l.id, label: lineLabel(l) ?? l.code })), { value: 'none', label: 'No line yet' }]} />
        {depts.length > 1 ? <FilterSelect aria-label="Department" value={dept} onChange={(e) => setDept(e.target.value)} options={[{ value: '', label: 'All departments' }, ...depts.map((d) => ({ value: d, label: d }))]} /> : null}
        <span className="ml-auto" />
        {draft.data?.manages ? (
          <>
            <input
              ref={fileInput}
              type="file"
              accept=".xlsx"
              className="hidden"
              aria-label="Choose the Sevice Line Alloc workbook"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (!f) return;
                const before = new Set(all.map((p) => p.id));
                actions.importAlloc.mutate(
                  { file: f, fromMonth: month },
                  {
                    onSuccess: (r) => {
                      // The mutation refetches the master before this runs, so the new people are in the cache.
                      const after = qc.getQueryData<EmployeeDto[]>(misKeys.employees(bookId)) ?? [];
                      const newWithoutLine = after.filter((p) => p.active && !p.serviceLineId && !before.has(p.id)).length;
                      toastSuccess(
                        [`${r.created} added`, `${r.updated} updated`, r.left ? `${r.left} marked as left` : null, r.rejoined ? `${r.rejoined} back again` : null].filter(Boolean).join(', '),
                        [
                          newWithoutLine ? (newWithoutLine === 1 ? '1 new person needs a service line' : `${newWithoutLine} new people need a service line`) : null,
                          r.leftNames.length ? `Not in the sheet, so marked as left from ${monthLabel(month)}: ${r.leftNames.join(', ')}` : null,
                          r.unassignedCategories.length ? `No service line yet for: ${r.unassignedCategories.join(', ')}` : null,
                        ]
                          .filter(Boolean)
                          .join(' · ') || undefined,
                      );
                    },
                    onError: (err) => toastError('Could not import the sheet', err.message),
                  },
                );
              }}
            />
            <Button variant="secondary" size="sm" disabled={actions.importAlloc.isPending} onClick={() => fileInput.current?.click()}>
              <Upload className="h-4 w-4" /> Import &ldquo;Sevice Line Alloc&rdquo;
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setEditingLines(true)}>
              <ListOrdered className="h-4 w-4" /> Service lines
            </Button>
          </>
        ) : null}
        <Button size="sm" onClick={() => setEditing('new')}>
          <Plus className="h-4 w-4" /> Add
        </Button>
      </div>

      <DashDataTable
        columns={columns}
        rows={shown}
        rowKey={(e) => e.id}
        empty={all.length ? 'No active employee matches.' : 'No employees yet. Import the "Sevice Line Alloc" sheet, or add people as uploads find them.'}
        mobile={(e) => (
          <button type="button" className="flex w-full flex-col text-left" onClick={() => setEditing(e)}>
            <span className="font-medium text-ink">{e.name}</span>
            <span className="text-[12.5px] text-ink-muted">
              {e.code ?? '–'} · {e.department ?? '–'} · {lineName(e.serviceLineId) ?? 'No line'}
            </span>
          </button>
        )}
      />

      {leftPeople.length ? (
        <div className="flex flex-col gap-2">
          <Button variant="quiet" size="sm" className="self-start" aria-expanded={showLeft} onClick={() => setShowLeft((v) => !v)}>
            {showLeft ? `Hide people who left (${leftPeople.length})` : `Show people who left (${leftPeople.length})`}
          </Button>
          {showLeft ? (
            <section aria-label="People who left" className="flex flex-col gap-2">
              <h3 className="text-[13px] font-semibold text-ink-2">People who left</h3>
              <DashDataTable
                columns={columns}
                rows={leftPeople}
                rowKey={(e) => e.id}
                mobile={(e) => (
                  <button type="button" className="flex w-full flex-col text-left" onClick={() => setEditing(e)}>
                    <span className="font-medium text-ink">{e.name}</span>
                    <span className="text-[12.5px] text-ink-muted">
                      {e.code ?? '–'} · Left {e.leftMonth ? monthLabel(e.leftMonth.slice(0, 7)) : ''}
                    </span>
                  </button>
                )}
              />
            </section>
          ) : null}
        </div>
      ) : null}

      {editingLines ? <ServiceLinesDialog bookId={bookId} lines={lines} onClose={() => setEditingLines(false)} /> : null}
      {editing ? <EmployeeDialog bookId={bookId} month={month} lines={lines} employee={editing === 'new' ? null : editing} onClose={() => setEditing(null)} /> : null}
    </div>
  );
}

function EmployeeDialog({ bookId, month, lines, employee, onClose }: { bookId: string; month: string; lines: ServiceLine[]; employee: EmployeeDto | null; onClose: () => void }) {
  const actions = useMisActions(bookId, month);
  const [form, setForm] = useState({
    code: employee?.code ?? '',
    name: employee?.name ?? '',
    department: employee?.department ?? '',
    serviceLineId: employee?.serviceLineId ?? '',
    subLine: employee?.subLine ?? '',
    fromMonth: month,
  });
  const [alias, setAlias] = useState('');
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const moved =
    employee &&
    ((form.serviceLineId || null) !== employee.serviceLineId || (form.subLine.trim() || null) !== employee.subLine || (form.department.trim() || null) !== employee.department);
  const fail = (title: string) => (e: Error) => toastError(title, e.message);

  const save = () => {
    if (!employee) {
      actions.createEmployee.mutate(
        { code: form.code.trim() || null, name: form.name.trim(), department: form.department.trim() || null, serviceLineId: form.serviceLineId || null, subLine: form.subLine.trim() || null, fromMonth: form.fromMonth },
        { onSuccess: onClose, onError: fail('Could not add the employee') },
      );
      return;
    }
    actions.changeEmployee.mutate(
      {
        id: employee.id,
        change: {
          action: 'update',
          name: form.name.trim(),
          code: form.code.trim() || null,
          department: form.department.trim() || null,
          serviceLineId: form.serviceLineId || null,
          subLine: form.subLine.trim() || null,
          ...(moved ? { fromMonth: form.fromMonth } : {}),
        },
      },
      { onSuccess: onClose, onError: fail('Could not save') },
    );
  };
  // Why Save is off; the reason moves to the name box.
  const blocker = firstBlocker([{ when: !form.name.trim(), reason: 'Enter the name', to: 'mis-employee-name' }]);

  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={employee ? employee.name : 'Add an employee'}
      footer={
        <>
          <SubmitBlockNote id="mis-employee-why" blocker={blocker} className="mr-auto" />
          {employee?.active ? (
            <Button variant="quiet" onClick={() => actions.changeEmployee.mutate({ id: employee.id, change: { action: 'left', month } }, { onSuccess: onClose, onError: fail('Could not mark as left') })}>
              Mark as left from {monthLabel(month)}
            </Button>
          ) : null}
          <Button onClick={save} disabled={Boolean(blocker)} aria-describedby={blocker ? 'mis-employee-why' : undefined}>
            Save
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={LABEL}>
          Employee ID
          <input className={INPUT} value={form.code} onChange={set('code')} />
        </label>
        <label className={LABEL}>
          Name
          <input id="mis-employee-name" className={INPUT} value={form.name} onChange={set('name')} />
        </label>
        <label className={LABEL}>
          Department
          <input className={INPUT} value={form.department} onChange={set('department')} />
        </label>
        <label className={LABEL}>
          Service line
          <select className={INPUT} value={form.serviceLineId} onChange={set('serviceLineId')}>
            <option value="">Not decided yet</option>
            <LineOptions lines={lines} />
          </select>
        </label>
        <label className={LABEL}>
          Sub-line
          <input className={INPUT} value={form.subLine} onChange={set('subLine')} />
        </label>
        {!employee || moved ? (
          <label className={LABEL}>
            {employee ? 'The change applies from' : 'From month'}
            <input type="month" className={INPUT} value={form.fromMonth} onChange={set('fromMonth')} />
          </label>
        ) : null}
      </div>
      {employee ? (
        <div className="mt-4">
          <p className="text-[12.5px] font-medium text-ink-2">Also known as (names seen in uploads)</p>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {employee.aliases.map((a) => (
              <span key={a} className="inline-flex items-center gap-1 rounded-full bg-ink/[.06] px-2 py-0.5 text-[12.5px]">
                {a}
                <button type="button" aria-label={`Remove ${a}`} onClick={() => actions.changeEmployee.mutate({ id: employee.id, change: { action: 'unalias', aliasKey: a } }, { onError: fail('Could not remove') })}>
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
            <input aria-label="New alias" placeholder="Add a name" className={`${INPUT} h-7 w-40 text-[12.5px]`} value={alias} onChange={(e) => setAlias(e.target.value)} />
            <Button
              size="sm"
              variant="secondary"
              disabled={!alias.trim()}
              onClick={() => actions.changeEmployee.mutate({ id: employee.id, change: { action: 'alias', name: alias.trim() } }, { onSuccess: () => setAlias(''), onError: fail('Could not add the name') })}
            >
              Add
            </Button>
          </div>
        </div>
      ) : null}
    </Modal>
  );
}
