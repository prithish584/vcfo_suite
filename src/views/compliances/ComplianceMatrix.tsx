'use client';

import Link from 'next/link';
import { useMemo } from 'react';
import { DashSection } from '@/components/dash/DashSection';
import { EmptyState } from '@/components/ui/empty-state';
import { PopoverCard } from '@/components/ui/popover';
import { SpectrumTabs } from '@/components/ui/spectrum-tabs';
import { MATRIX_BOX, MATRIX_CELL, MATRIX_TD, MATRIX_TH, MATRIX_TH_CLIENT } from '@/components/intern/matrix-classes';
import { MatrixClientCell, MatrixLegend } from '@/components/intern/matrix-parts';
import { shortCompany } from '@/components/super/parts/super-text';
import { useRememberedState } from '@/hooks/use-remembered-state';
import { displayName } from '@/lib/client-portal/compliances';
import {
  buildComplianceMatrix,
  periodTitle,
  type MatrixArea,
  type MatrixCell,
  type MatrixPeriod,
} from '@/lib/compliance/compliance-matrix';
import type { FilingRow } from '@/lib/compliance/filings';
import { filingWord, plainDate } from '@/lib/compliance/spectrum-status';
import { WordChip } from '@/views/compliances/spectrum-parts';
import { cn } from '@/lib/utils';

const PERIODS: { key: MatrixPeriod; label: string }[] = [
  { key: 'month', label: 'This month' },
  { key: 'quarter', label: 'Quarter' },
  { key: 'year', label: 'Year' },
];

function isPeriod(v: unknown): v is MatrixPeriod {
  return v === 'month' || v === 'quarter' || v === 'year';
}

function cellWord(cell: MatrixCell): string {
  if (cell.state === 'filed') return 'all filed';
  if (cell.state === 'late') return 'overdue';
  return `next due ${cell.day}`;
}

/**
 * CLIENTS × COMPLIANCES — the staff matrix on the Filings page (tab "Matrix"). One row per
 * client, one column per compliance area with a filing in the period. A cell is the worst state
 * of that area (`cellState`); a click opens a pop-up with each form, its due date and status,
 * each linking to the filing's page. Same cell, heads and legend as `FilingsMatrix`.
 *
 * The rows are the caller's scoped register rows (`useFilings`, scoped by `AuthContext` in
 * `getFilings`), so a lead sees only their own clients and items. The period pick is remembered
 * per person in this browser.
 */
export function ComplianceMatrix({
  rows,
  now,
  hrefOf,
  personId,
  loading,
}: {
  rows: FilingRow[];
  now: Date;
  /** The page a filing opens (the obligation instance page). */
  hrefOf: (row: FilingRow) => string;
  /** The signed-in person, so the period pick is remembered per person. */
  personId?: string;
  loading?: boolean;
}) {
  const [period, setPeriod] = useRememberedState<MatrixPeriod>(
    `compliance-matrix:period${personId ? `:${personId}` : ''}`,
    'month',
    isPeriod,
  );
  const matrix = useMemo(() => buildComplianceMatrix(rows, period, now), [rows, period, now]);
  const { areas } = matrix;

  return (
    <DashSection
      title={`Clients × compliances · ${periodTitle(period, now)}`}
      meta={loading ? undefined : String(matrix.rows.length)}
      loading={loading}
      flush
      right={
        <SpectrumTabs
          variant="underline"
          label="Matrix period"
          className="border-b-0"
          items={PERIODS}
          value={period}
          onChange={(v) => setPeriod(isPeriod(v) ? v : 'month')}
        />
      }
    >
      {matrix.rows.length === 0 ? (
        <EmptyState title="No filings due in this period" className="m-4" />
      ) : (
        <>
          <div className="max-w-full overflow-x-auto">
            <table className="w-full border-collapse text-[12.5px]" style={{ minWidth: 200 + areas.length * 72 }}>
              <caption className="sr-only">Clients by compliance area</caption>
              <thead>
                <tr>
                  <th scope="col" className={MATRIX_TH_CLIENT}>
                    Client
                  </th>
                  {areas.map((area) => (
                    <th key={area} scope="col" className={cn('w-[72px]', MATRIX_TH)}>
                      {area}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {matrix.rows.map((r) => (
                  <tr key={r.engagementId}>
                    <MatrixClientCell name={r.companyName} />
                    {areas.map((area) => (
                      <td key={area} className={MATRIX_TD}>
                        <AreaCell area={area} client={r.companyName} cell={r.cells.get(area)} now={now} hrefOf={hrefOf} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <MatrixLegend count={matrix.rows.length} />
        </>
      )}
    </DashSection>
  );
}

function AreaCell({
  area,
  client,
  cell,
  now,
  hrefOf,
}: {
  area: MatrixArea;
  client: string;
  cell: MatrixCell | undefined;
  now: Date;
  hrefOf: (row: FilingRow) => string;
}) {
  if (!cell) return <span className={cn(MATRIX_BOX, MATRIX_CELL.na)} title={`${area} · not applicable`} />;
  const label = `${shortCompany(client)} · ${area} · ${cellWord(cell)}`;
  return (
    <PopoverCard
      label={`${shortCompany(client)} · ${area}`}
      title={`${shortCompany(client)} · ${area}`}
      width={320}
      trigger={
        <button
          type="button"
          aria-label={label}
          title={label}
          className={cn(
            MATRIX_BOX,
            MATRIX_CELL[cell.state],
            'cursor-pointer focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-focus-ring',
          )}
        >
          {cell.state === 'filed' ? '✓' : cell.state === 'late' ? '!' : cell.day}
        </button>
      }
    >
      <ul className="py-1">
        {cell.rows.map((row) => (
          <li key={row.id}>
            <Link
              href={hrefOf(row)}
              className="flex items-center gap-3 px-4 py-2 text-[13.5px] hover:bg-surface-sunken focus-visible:bg-surface-sunken focus-visible:outline-none"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium text-ink">{displayName(row.particular)}</span>
                <span className="block text-[12.5px] text-ink-muted">
                  Due {plainDate(row.dueDate, now)}
                  {row.periodLabel ? ` · ${row.periodLabel}` : ''}
                </span>
              </span>
              <WordChip word={filingWord(row, now)} filing />
            </Link>
          </li>
        ))}
      </ul>
    </PopoverCard>
  );
}
