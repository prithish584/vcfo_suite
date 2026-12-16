'use client';

import { Fragment, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import type { ChecklistItem } from '@/data/checklist';
import type { Engagement } from '@/data/engagements';
import { ChecklistPhaseStepRow } from '@/components/incorporation/ChecklistPhaseStepRow';
import { InternPhaseSections } from '@/components/incorporation/InternOverviewProgress';
import type { ChecklistItemStateSlice } from '@/lib/checklist/checklist-state-key';
import { getStepGate, type ChecklistStepGate } from '@/lib/checklist/checklist-step-gate';
import { buildIncorporationModel } from '@/lib/client-portal/step-model';
import { stepsOff, withoutScopedOff } from '@/lib/scope/client-scope';
import {
  internOverviewNow,
  internOverviewPhases,
  internPhaseStepCounts,
} from '@/lib/intern/intern-overview-progress';
import { orderByMcaSection, partBStepDisplayLabel } from '@/lib/checklist/part-b-sections';
import { recordStepPlace } from '@/views/client-record/RecordHeadParts';
import { StepAboutPanel } from '@/views/client-record/StepAboutPanel';
import { useLatestSentEmailByStep } from '@/components/email/StepEmailsSent';
import { IncorporationDocumentsJourneyRow } from '@/components/doc-pack/IncorporationDocumentsJourneyRow';

/** The step the Incorporation Documents row follows: KYC Review & DSC. */
const INCORPORATION_DOCUMENTS_AFTER_STEP = 'pre-7';

/** The registrations phase: the record's Registrations tab lists it, so this card does not. */
const REGISTRATION_PHASE = 'registration-phase-4';

/** The record's names for the three phases (prototype `PHASE_LABEL`); the timeline card uses the same words. */
const PHASE_LABEL: Record<string, string> = {
  'pre-inc-phase-1': 'Name application',
  'pre-inc-phase-2': 'Incorporation',
  'post-inc-phase-3': 'Post-incorporation',
};

/**
 * STEPS CARD of a staff client record (prototype `ClientRecordScreen` "Steps" card with
 * `PhaseTrack` and `StepList`). One card for the lead, the manager and the admin: the ST5 phase
 * track shows each phase's progress, and the phases sit below it as collapsible sections that
 * list their steps with dates, holder, lead and status. "What's this?" opens the step's Ask VCFO
 * panel.
 *
 * The card holds the incorporation phases only: name application, incorporation and
 * post-incorporation, without the post-incorporation steps switched off on the Scope tab. The registrations have their own tab on the record (owner, 12 Dec 2026),
 * as the client's Incorporation page leaves them to the Registrations page (D1).
 *
 * `gates` decide the marks and are the viewer's own (a lead's are the intern gates; a manager or
 * admin reads with the client gates, so nothing here edits). `hrefFor` is the role's step route.
 */
export function RecordStepsCard({
  engagement,
  state,
  gates,
  hrefFor,
  onOpen,
  leadName,
}: {
  engagement: Engagement;
  state: Record<string, ChecklistItemStateSlice | undefined>;
  gates: Record<string, ChecklistStepGate>;
  hrefFor: (item: ChecklistItem) => string;
  /** Opens a step (the row click). */
  onOpen: (item: ChecklistItem) => void;
  leadName?: string | null;
}) {
  const today = new Date().toISOString().slice(0, 10);
  // Post-incorporation steps switched off on the Scope tab are not listed or counted (16 Dec 2026).
  const hiddenKey = stepsOff(engagement.scopeOff).join(',');
  const hidden = useMemo(() => (hiddenKey ? new Set(hiddenKey.split(',')) : null), [hiddenKey]);
  const phases = useMemo(
    () =>
      internOverviewPhases()
        .filter((phase) => phase.id !== REGISTRATION_PHASE)
        .map((phase) => ({ ...phase, items: withoutScopedOff(phase.items, hidden) })),
    [hidden],
  );
  // GL-07: each step card shows who last emailed from it, when, to whom and the subject.
  const lastEmails = useLatestSentEmailByStep(engagement.id);
  const model = useMemo(() => buildIncorporationModel(state, engagement.schedule ?? null, today, hidden), [state, engagement.schedule, today, hidden]);
  // The catalog runs the registrations last, so a registration is "now" only when every step here
  // is done or not open yet; the card then has no current step.
  const now = useMemo(() => {
    const current = internOverviewNow(gates);
    return current && current.phaseId !== REGISTRATION_PHASE ? current : null;
  }, [gates]);
  const [about, setAbout] = useState<{ id: string; label: string } | null>(null);

  const openPhase = useSearchParams().get('phase');
  // Steps are numbered across the phases (prototype `PHASE_RANGE`).
  let counted = 0;
  const tabs = phases.map((phase) => {
    const { done, total } = internPhaseStepCounts(phase.items, gates);
    const range = `Steps ${counted + 1}–${counted + total}`;
    counted += total;
    return { id: phase.id, title: phase.title, label: PHASE_LABEL[phase.id], done, total, range: total ? range : undefined };
  });
  const nowPlace = now ? recordStepPlace(now.item.id) : null;
  const totalDone = tabs.reduce((n, t) => n + t.done, 0);
  const total = tabs.reduce((n, t) => n + t.total, 0);

  const row = (it: ChecklistItem, index: number, count: number, above?: ChecklistItem) => (
    <ChecklistPhaseStepRow
      key={it.id}
      item={it}
      gate={getStepGate(gates, it.id)}
      engagement={engagement}
      onOpen={onOpen}
      stepLabel={partBStepDisplayLabel(it.id, recordStepPlace(it.id)?.code)}
      facts={model.byId[it.id]}
      leadName={leadName}
      onAbout={(item) => setAbout({ id: item.id, label: partBStepDisplayLabel(item.id, recordStepPlace(item.id)?.code ?? `Step ${index + 1}`) })}
      connector={index < count - 1}
      connectorAbove={above ? (getStepGate(gates, above.id).kind === 'done' ? 'done' : 'todo') : undefined}
      today={today}
      lastEmail={lastEmails.get(it.id)}
    />
  );

  return (
    <>
      <InternPhaseSections
        engagementId={engagement.id}
        currentPhaseId={now?.phaseId ?? null}
        phases={tabs}
        openPhaseId={openPhase ? tabs[Number(openPhase) - 1]?.id : null}
        headMeta={`${totalDone} of ${total} tasks${nowPlace ? ` · ${nowPlace.code} of ${nowPlace.of}` : ''}`}
        headAction={
          now ? (
            <Link href={hrefFor(now.item)} className="shrink-0 text-[13px] font-medium text-brand-text hover:underline">
              Open current step ›
            </Link>
          ) : null
        }
      >
        {(phaseId) => {
          const phase = phases.find((group) => group.id === phaseId);
          if (!phase) return null;
          // SB-01: Part B is listed in MCA form order; the gates still follow the checklist order.
          const shown = orderByMcaSection(phase.items, (it) => it.id);
          // INCORPORATION DOCUMENTS sits right after KYC Review & DSC (owner, 12 November 2026).
          return (
            <div className="flex flex-col">
              {shown.map((it, i) => {
                const stepRow = row(it, i, shown.length, shown[i - 1]);
                if (it.id !== INCORPORATION_DOCUMENTS_AFTER_STEP) return stepRow;
                const kycDone = getStepGate(gates, it.id).kind === 'done';
                return (
                  <Fragment key={it.id}>
                    {stepRow}
                    <IncorporationDocumentsJourneyRow
                      engagement={engagement}
                      kycDone={kycDone}
                      connectorAbove={kycDone ? 'done' : 'todo'}
                      connector={i < shown.length - 1}
                    />
                  </Fragment>
                );
              })}
            </div>
          );
        }}
      </InternPhaseSections>
      <StepAboutPanel
        stepId={about?.id ?? null}
        stepLabel={about?.label}
        engagementId={engagement.id}
        onClose={() => setAbout(null)}
      />
    </>
  );
}
