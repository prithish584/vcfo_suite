'use client';

import { useMemo, type ReactNode } from 'react';
import { WarnNote } from '@/components/ui/warn-note';
import { DashSection } from '@/components/dash/DashSection';
import { useApp } from '@/context/AppContext';
import type { Engagement } from '@/data/engagements';
import { plannedDirectors, plannedDocuments, plannedRegistrations } from '@/views/client-record/planned-tabs';

/**
 * The Directors, Registrations and Documents tabs of a client that is not incorporated yet: one
 * line on when the tab fills, then what will come, greyed (the Compliances tab does the same).
 */
function PlannedTab({ note, title, rows }: { note: string; title: string; rows: Array<{ key: string; label: string; aside?: ReactNode }> }) {
  return (
    <div className="grid gap-3">
      {rows.length === 0 ? (
        <p className="flex items-center gap-1.5 text-[13.5px] text-ink-muted">
          Starts at incorporation
          <WarnNote message={note} />
        </p>
      ) : (
        <DashSection title={title} meta={<span className="inline-flex items-center gap-1.5">{rows.length}<WarnNote message={note} /></span>} flush>
          <ul className="m-0 grid list-none p-0 text-ink-muted">
            {rows.map((r) => (
              <li key={r.key} className="flex items-center gap-2.5 border-t border-line-soft px-4 py-2.5 text-[14px] first:border-t-0 md:px-5">
                <span aria-hidden className="h-3.5 w-3.5 flex-none rounded-[3px] border-[1.5px] border-line" />
                <span className="min-w-0 truncate">{r.label}</span>
                {r.aside ? <span className="ml-auto flex-none text-[12.5px]">{r.aside}</span> : null}
              </li>
            ))}
          </ul>
        </DashSection>
      )}
    </div>
  );
}

export function PlannedDirectors({ engagement }: { engagement: Engagement }) {
  const { getStateForEngagement } = useApp();
  const names = useMemo(() => plannedDirectors(getStateForEngagement(engagement)), [engagement, getStateForEngagement]);
  return (
    <PlannedTab
      title="Planned"
      note={names.length > 0 ? 'Directors are added at incorporation · the DIN comes after SPICe+' : 'Directors are added at incorporation · enter them in Client Details'}
      rows={names.map((n) => ({ key: n, label: n, aside: 'DIN after SPICe+' }))}
    />
  );
}

export function PlannedRegistrations({ engagement }: { engagement: Engagement }) {
  const { getStateForEngagement } = useApp();
  const rows = useMemo(() => plannedRegistrations(engagement, getStateForEngagement, new Date()), [engagement, getStateForEngagement]);
  return (
    <PlannedTab
      title="Planned"
      note="Registrations start at incorporation"
      rows={rows.map((r) => ({ key: r.key, label: r.name, aside: r.authority }))}
    />
  );
}

export function PlannedDocuments({ engagement }: { engagement: Engagement }) {
  const rows = useMemo(() => plannedDocuments(engagement).map((label) => ({ key: label, label })), [engagement]);
  return <PlannedTab title="Planned" note="Documents appear as the incorporation steps finish" rows={rows} />;
}
