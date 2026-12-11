'use client';

import { useMemo } from 'react';
import { WarnNote } from '@/components/ui/warn-note';
import { DashSection } from '@/components/dash/DashSection';
import { EFilingGrid } from '@/components/dash/EFilingGrid';
import { useApp } from '@/context/AppContext';
import type { Engagement } from '@/data/engagements';
import { plainDate } from '@/lib/compliance/spectrum-status';
import { plannedCompliances, type PlannedFiling } from '@/views/compliances/planned-compliances';

const FREQUENCY: Record<PlannedFiling['frequency'], string> = {
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  'half-yearly': 'Half-yearly',
  annual: 'Annual',
  'one-time': 'One time',
};

/**
 * The Compliances tab of a client that is not incorporated yet: one line on when compliance
 * starts, then every statutory filing it will owe, each with a grey (not started) box and its
 * first due date from the expected COI date. On the COI date the live list takes over.
 */
export function PlannedCompliances({ engagement }: { engagement: Engagement }) {
  const { getStateForEngagement } = useApp();
  const now = useMemo(() => new Date(), []);
  const plan = useMemo(
    () => plannedCompliances(engagement, getStateForEngagement(engagement), now.toISOString().slice(0, 10)),
    [engagement, getStateForEngagement, now],
  );

  return (
    <div className="grid gap-3">
      <DashSection
        title="Planned"
        meta={
          <span className="inline-flex items-center gap-1.5">
            {plan.rows.length || null}
            <WarnNote
              message={
                plan.coiOn
                  ? `Compliances start at incorporation · expected COI ${plainDate(plan.coiOn, now)}`
                  : 'Compliances start at incorporation · set the expected COI date to see due dates'
              }
            />
          </span>
        }
        flush
      >
        <EFilingGrid
          caption="Planned compliances"
          rows={plan.rows}
          rowKey={(r) => r.filing}
          pageSize={50}
          minWidth={560}
          empty="No statutory filing applies yet"
          columns={[
            {
              key: 'filing',
              header: 'Filing',
              render: (r) => (
                <span className="flex min-w-0 items-center gap-2.5">
                  <span aria-hidden className="h-3.5 w-3.5 flex-none rounded-[3px] border-[1.5px] border-line" />
                  <span className="truncate font-medium text-ink">{r.filing}</span>
                </span>
              ),
            },
            { key: 'law', header: 'Law', width: '140px', render: (r) => r.authority },
            { key: 'frequency', header: 'Frequency', width: '120px', render: (r) => FREQUENCY[r.frequency] ?? r.frequency },
            {
              key: 'due',
              header: 'First due',
              width: '130px',
              render: (r) => <span className="tabular-nums text-ink-muted">{r.firstDue ? plainDate(r.firstDue, now) : 'After COI'}</span>,
            },
          ]}
        />
      </DashSection>
    </div>
  );
}
