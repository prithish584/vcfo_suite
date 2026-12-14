'use client';

import { useState } from 'react';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { SubmitBlockNote } from '@/components/ui/submit-block';
import { firstBlocker } from '@/lib/submit-block';
import { useSaveServiceLines } from '@/hooks/use-mis-lines';
import type { ServiceLine, ServiceLineKind } from '@/lib/mis/model';
import { withStandardLines } from '@/lib/mis/service-lines';
import { toastSuccess } from '@/lib/toast-errors';
import { INPUT } from '../ui';

type Row = { key: string; saved: boolean; code: string; name: string; kind: ServiceLineKind; sort: string; active: boolean };

const KIND_LABEL: Record<ServiceLineKind, string> = { line: 'Revenue line', overhead_pool: 'Overhead pool' };

/**
 * The book's service lines, named once (owner, 1 Dec 2026): the "Sevice Line Alloc" sheet only
 * gives codes such as TA, so this is where TA becomes "Talent Acquisition". The manager edits each
 * line's full name, kind and order, and adds lines. A saved line's code is fixed, because lines are
 * saved by code; a new line's code must differ from every other code, which the repository checks.
 *
 * "Use Summit's four lines" (owner, 1 Dec 2026; renamed from SBC's on 10 Dec 2026) fills in Business Support Services, Talent
 * Acquisition, Real Estate and Consulting (src/lib/mis/service-lines.ts): a matching line is
 * renamed, a missing one is added, and any other revenue line is marked to be retired, which keeps
 * its past months but takes it out of the pickers. The manager sees every change before Save and
 * can keep a line with Keep.
 */
export function ServiceLinesDialog({ bookId, lines, onClose }: { bookId: string; lines: ServiceLine[]; onClose: () => void }) {
  const save = useSaveServiceLines(bookId);
  const [rows, setRows] = useState<Row[]>(() =>
    [...lines].sort((a, b) => a.sort - b.sort).map((l) => ({ key: l.id, saved: true, code: l.code, name: l.name, kind: l.kind, sort: String(l.sort), active: true })),
  );
  const [added, setAdded] = useState(0);
  const change = (key: string, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  const addLine = () => {
    const next = rows.reduce((m, r) => Math.max(m, Number.parseInt(r.sort, 10) || 0), -1) + 1;
    setRows((rs) => [...rs, { key: `new-${added}`, saved: false, code: '', name: '', kind: 'line', sort: String(next), active: true }]);
    setAdded((n) => n + 1);
  };
  const useStandard = () =>
    setRows((rs) => {
      const byCode = new Map(rs.map((r) => [r.code, r]));
      return withStandardLines(rs.filter((r) => r.code.trim()).map((r) => ({ code: r.code, name: r.name, kind: r.kind, sort: Number.parseInt(r.sort, 10) || 0 }))).map((l) => {
        const was = byCode.get(l.code);
        return { key: was?.key ?? `std-${l.code}`, saved: was?.saved ?? false, code: l.code, name: l.name, kind: l.kind, sort: String(l.sort), active: l.active !== false };
      });
    });
  const ready = rows.every((r) => r.code.trim());

  const submit = () =>
    save.mutate(
      rows.map((r) => ({ code: r.code.trim(), name: r.name.trim(), kind: r.kind, sort: Number.parseInt(r.sort, 10) || 0, active: r.active })),
      {
        onSuccess: () => {
          toastSuccess('Service lines saved');
          onClose();
        },
      },
    );

  const newNumber = new Map(rows.filter((r) => !r.saved).map((r, i) => [r.key, i + 1]));
  const codeId = (key: string) => `service-line-code-${key}`;
  // Why Save is off: a new line has no code yet. The reason moves to that code box.
  const noCode = rows.find((r) => !r.code.trim());
  const blocker = firstBlocker([
    { when: noCode, reason: noCode && !noCode.saved ? `Enter a code for new line ${newNumber.get(noCode.key)}` : 'Enter a code for every line', to: noCode ? codeId(noCode.key) : undefined },
  ]);
  return (
    <Modal
      open
      size="lg"
      onOpenChange={(o) => !o && onClose()}
      title="Service lines"
      description="Name each service line once; the full name shows wherever the line does."
      footer={
        <>
          <Button variant="quiet" onClick={addLine}>
            <Plus className="h-4 w-4" /> Add a line
          </Button>
          <Button variant="quiet" className="mr-auto" onClick={useStandard}>
            Use Summit&apos;s four lines
          </Button>
          <SubmitBlockNote id="service-lines-why" blocker={blocker} />
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={Boolean(blocker) || !ready || save.isPending} aria-describedby={blocker ? 'service-lines-why' : undefined}>
            Save
          </Button>
        </>
      }
    >
      <p className="text-[13px] text-ink-2">Code from the sheet; name shown on every tab.</p>
      {rows.length ? (
        <div className="mt-3 flex flex-col gap-2" role="table" aria-label="Service lines">
          <div role="row" className="hidden gap-2 text-[12.5px] font-medium text-ink-2 sm:grid sm:grid-cols-[6.5rem_minmax(0,1fr)_10rem_5rem]">
            <span role="columnheader">Code</span>
            <span role="columnheader">Full name</span>
            <span role="columnheader">Kind</span>
            <span role="columnheader">Order</span>
          </div>
          {rows.map((r) => {
            const label = r.saved ? r.code : `new line ${newNumber.get(r.key)}`;
            return (
              <div key={r.key} role="row" className={`grid grid-cols-2 gap-2 sm:grid-cols-[6.5rem_minmax(0,1fr)_10rem_5rem] sm:items-center ${r.active ? '' : 'opacity-60'}`}>
                <span role="cell" className="min-w-0">
                  {r.saved ? (
                    <span className="font-mono text-[13.5px] text-ink">{r.code}</span>
                  ) : (
                    <input id={codeId(r.key)} aria-label={`Code of ${label}`} placeholder="Code" className={`${INPUT} font-mono`} value={r.code} onChange={(e) => change(r.key, { code: e.target.value })} />
                  )}
                </span>
                <span role="cell" className="min-w-0">
                  <input aria-label={`Full name of ${label}`} placeholder="Talent Acquisition" className={INPUT} value={r.name} onChange={(e) => change(r.key, { name: e.target.value })} />
                </span>
                <span role="cell" className="min-w-0">
                  <select aria-label={`Kind of ${label}`} className={INPUT} value={r.kind} onChange={(e) => change(r.key, { kind: e.target.value as ServiceLineKind })}>
                    {(Object.keys(KIND_LABEL) as ServiceLineKind[]).map((k) => (
                      <option key={k} value={k}>
                        {KIND_LABEL[k]}
                      </option>
                    ))}
                  </select>
                </span>
                <span role="cell" className="min-w-0">
                  <input aria-label={`Order of ${label}`} type="number" step={1} className={INPUT} value={r.sort} onChange={(e) => change(r.key, { sort: e.target.value })} />
                </span>
                {r.active ? null : (
                  <span role="cell" className="col-span-full flex items-center gap-2 text-[12.5px] text-warning">
                    Will be retired: past months keep it, the pickers drop it.
                    <Button size="sm" variant="quiet" onClick={() => change(r.key, { active: true })}>
                      Keep {r.code}
                    </Button>
                  </span>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <p className="mt-3 text-[13px] text-ink-muted">No service lines yet. Add the first one.</p>
      )}
      {save.error ? (
        <p role="alert" className="mt-3 text-[13px] text-danger">
          {save.error.message}
        </p>
      ) : null}
    </Modal>
  );
}
