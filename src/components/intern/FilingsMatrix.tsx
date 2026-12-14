'use client';

import { useMemo } from 'react';
import { DashSection } from '@/components/dash/DashSection';
import { EmptyState } from '@/components/ui/empty-state';
import { MATRIX_BOX, MATRIX_CELL, MATRIX_TD, MATRIX_TH, MATRIX_TH_CLIENT } from '@/components/intern/matrix-classes';
import { MatrixClientCell, MatrixLegend } from '@/components/intern/matrix-parts';
import type { ComplianceFiling } from '@/data/compliance';
import type { Engagement } from '@/data/engagements';
import { ymdInIst } from '@/lib/intern/intern-work';
import { cn } from '@/lib/utils';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MAX_FORMS = 9;
type Cell = { state: 'filed' | 'soon' | 'late' | 'upcoming'; day: number };

/**
 * Clients × filings for this month (prototype `FilingsMatrix`): one row per client, one column
 * per form due this month (up to nine, the most common first). A cell shows ✓ when filed, ! when
 * late, else the due day; amber when due within seven days. A blank cell means that client has
 * no such filing this month. Built from the stored filings only.
 */
export function FilingsMatrix({ filings, engagements, now }: { filings: ComplianceFiling[]; engagements: Engagement[]; now: Date }) {
  const today = ymdInIst(now);
  const month = today.slice(0, 7);
  const { forms, rows } = useMemo(() => {
    const inMonth = filings.filter((f) => f.nextDue?.slice(0, 7) === month);
    const tally = new Map<string, number>();
    for (const f of inMonth) tally.set(f.filing, (tally.get(f.filing) ?? 0) + 1);
    const forms = [...tally.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, MAX_FORMS)
      .map(([form]) => form);
    const names = new Map(engagements.map((e) => [e.id, e.companyName]));
    const byClient = new Map<string, Map<string, Cell>>();
    const soonLimit = new Date(`${today}T00:00:00Z`).getTime() + 7 * 86_400_000;
    for (const f of inMonth) {
      if (!forms.includes(f.filing) || !names.has(f.engagementId)) continue;
      const due = f.nextDue.slice(0, 10);
      const dueT = new Date(`${due}T00:00:00Z`).getTime();
      const state: Cell['state'] =
        f.status === 'filed' ? 'filed' : f.status === 'overdue' || due < today ? 'late' : dueT <= soonLimit ? 'soon' : 'upcoming';
      const cells = byClient.get(f.engagementId) ?? new Map<string, Cell>();
      cells.set(f.filing, { state, day: Number(due.slice(8, 10)) });
      byClient.set(f.engagementId, cells);
    }
    const rows = [...byClient.entries()]
      .map(([id, cells]) => ({ id, name: names.get(id) ?? '', cells }))
      .sort((a, b) => a.name.localeCompare(b.name));
    return { forms, rows };
  }, [filings, engagements, month, today]);

  return (
    <DashSection title={`Clients × filings · ${MONTHS[Number(month.slice(5, 7)) - 1]}`} meta={String(rows.length)} flush>
      {rows.length === 0 ? (
        <EmptyState title="No filings due this month" className="m-4" />
      ) : (
        <>
        <div className="max-w-full overflow-x-auto">
          <table className="w-full border-collapse text-[12.5px]" style={{ minWidth: 200 + forms.length * 58 }}>
            <caption className="sr-only">Clients by filings due this month</caption>
            <thead>
              <tr>
                <th scope="col" className={MATRIX_TH_CLIENT}>
                  Client
                </th>
                {forms.map((form) => (
                  <th key={form} scope="col" title={form} className={cn('w-[58px]', MATRIX_TH)}>
                    {/* "MGT-7" fits the 58px column; "Form MGT-7" ran past the card edge. */}
                    {form.replace(/^form\s+/i, '')}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <MatrixClientCell name={r.name} />
                  {forms.map((form) => {
                    const c = r.cells.get(form);
                    return (
                      <td key={form} className={MATRIX_TD}>
                        <span
                          className={cn(MATRIX_BOX, MATRIX_CELL[c?.state ?? 'na'])}
                          title={c ? `${form} · ${c.state === 'filed' ? 'filed' : c.state === 'late' ? 'overdue' : `due ${c.day}`}` : `${form} · not applicable`}
                        >
                          {!c ? '' : c.state === 'filed' ? '✓' : c.state === 'late' ? '!' : c.day}
                        </span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <MatrixLegend count={rows.length} />
        </>
      )}
    </DashSection>
  );
}
