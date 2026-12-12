'use client';

import { useEffect, useMemo } from 'react';
import { CircleCheck, CircleDashed, Clock, MonitorSmartphone } from 'lucide-react';
import { DashSection } from '@/components/dash/DashSection';
import { useSubjectInputs } from '@/components/compliances/use-compliance-records';
import { useApp } from '@/context/AppContext';
import { getItem } from '@/data/checklist';
import { useRegistrationFacts } from '@/hooks/use-registration-facts';
import {
  obligationNeedSpecs,
  registrationNeedSpecs,
  resolvePortalNeeds,
  summarisePortalNeeds,
  type PortalNeed,
  type PortalNeedSources,
  type PortalNeedState,
} from '@/lib/compliance/portal-needs';
import { serviceLineOf } from '@/lib/compliance/service-lines';
import { readProposedDirectors } from '@/lib/incorporation/proposed-directors';
import { cn } from '@/lib/utils';

export type PortalNeedsSubject =
  | { kind: 'obligation'; instanceId: string; obligationId: string; authority: string; area: string; name: string }
  | { kind: 'registration'; stepId: string; infoRequired: readonly string[] };

/**
 * PORTAL NEEDS — one card on each compliance period and each registration (CEO request, Dec 2026).
 *
 * It lists what the government portal asks for: the values (PAN, GSTIN, DIN), the documents and
 * the steps only a person does (sign in, OTP, DSC or EVC, payment, final submit). Each value or
 * document is Have (with the value and where in VCFO Suite it came from), To review, or Missing
 * (with where to fill it or what is asked from the client). The rules are in
 * `src/lib/compliance/portal-needs.ts`; this card only reads what the page can already read.
 */
export function PortalNeedsCard({ engagementId, subject }: { engagementId: string; subject: PortalNeedsSubject }) {
  const { engagements, getStateForEngagement, refreshEngagementChecklist } = useApp();
  const engagement = engagements.find((e) => e.id === engagementId) ?? null;

  // The register lists read the slim checklist; this card needs the full answers once.
  useEffect(() => {
    if (engagementId) void refreshEngagementChecklist(engagementId);
  }, [engagementId, refreshEngagementChecklist]);

  const subjectKey = subject.kind === 'obligation' ? subject.instanceId : subject.stepId;
  const inputs = useSubjectInputs({ engagementId, kind: subject.kind, key: subjectKey });
  const facts = useRegistrationFacts({ engagementId });
  const state = engagement ? getStateForEngagement(engagement) : null;

  const specs = useMemo(() => {
    if (subject.kind === 'registration') return registrationNeedSpecs(subject.stepId, subject.infoRequired);
    const line = serviceLineOf({ obligationId: subject.obligationId, authority: subject.authority, compliance: subject.area, particular: subject.name });
    return obligationNeedSpecs(subject.obligationId, line);
  }, [subject]);

  const needs = useMemo(() => {
    const dto = inputs.data;
    const own = new Map<string, string | null>();
    for (const f of [...(dto?.client ?? []), ...(dto?.sbc ?? [])]) {
      if (!own.has(f.key) || (!own.get(f.key) && f.value)) own.set(f.key, f.value);
    }
    const byStep = facts.data?.[engagementId] ?? {};
    const sources: PortalNeedSources = {
      subjectValue: (field) => (own.has(field) ? (own.get(field) ?? '') : undefined),
      checklistValue: (stepId, field) => {
        const slice = state?.[stepId] as { responses?: Record<string, unknown> } | undefined;
        const v = slice?.responses?.[field] ?? (slice as Record<string, unknown> | undefined)?.[field];
        return typeof v === 'string' ? v : null;
      },
      registrationNumber: (stepId) => byStep[stepId]?.number ?? null,
      docs: (dto?.docs ?? []).map((d) => ({ label: d.label, status: d.status, fileName: d.files[0]?.name ?? null })),
      directors: readProposedDirectors(state).map((d) => ({
        name: [d.values.firstName, d.values.middleName, d.values.lastName].filter((x) => x?.trim()).join(' '),
        din: d.values.din ?? '',
        hasDsc: /^(yes|true)$/i.test(d.values.hasDsc ?? ''),
        dscExpiry: d.values.dscExpiryDate ?? '',
      })),
      stepTitle: (stepId) => getItem(stepId)?.title ?? null,
    };
    return resolvePortalNeeds(specs, sources);
  }, [specs, inputs.data, facts.data, engagementId, state]);

  const sum = summarisePortalNeeds(needs);
  const loading = inputs.isPending;
  const meta = loading
    ? undefined
    : sum.ready
      ? 'Ready for the portal'
      : `${sum.blocking} to fill before the portal`;

  return (
    <DashSection title="Portal needs" meta={meta} loading={loading} bodyClassName="p-0">
      <p className="border-b border-line-soft px-4 py-2.5 text-[12.5px] text-ink-muted">
        What the portal asks for. Values and documents VCFO Suite holds are filled in; anything missing says where to fill it.
      </p>
      <NeedGroup title="Values" needs={needs.filter((n) => n.kind === 'value')} />
      <NeedGroup title="Documents" needs={needs.filter((n) => n.kind === 'document')} />
      <NeedGroup title="Done by a person on the portal" needs={needs.filter((n) => n.kind === 'portal')} />
    </DashSection>
  );
}

function NeedGroup({ title, needs }: { title: string; needs: PortalNeed[] }) {
  if (needs.length === 0) return null;
  return (
    <section aria-label={title} className="border-b border-line-soft last:border-b-0">
      <h3 className="px-4 pb-1 pt-3 text-[12px] font-medium uppercase tracking-wide text-ink-muted">{title}</h3>
      <ul>
        {needs.map((n) => (
          <li key={n.key} data-need={n.key} data-state={n.state} className="flex items-start gap-2.5 px-4 py-2 text-[13px]">
            <StateIcon state={n.state} />
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-baseline gap-x-2">
                <span className="font-medium text-ink">{n.label}</span>
                {!n.required ? <span className="text-[12px] text-ink-muted">optional</span> : null}
              </span>
              {n.value ? <span className="block break-words font-mono text-[12.5px] text-ink">{n.value}</span> : null}
              <span className={cn('block text-[12px]', n.state === 'missing' && n.required ? 'text-danger' : 'text-ink-muted')}>
                {n.state === 'have' ? `From ${n.from}` : n.todo}
              </span>
            </span>
            <StateWord state={n.state} />
          </li>
        ))}
      </ul>
    </section>
  );
}

const WORD: Record<PortalNeedState, string> = { have: 'Have', review: 'To review', missing: 'Missing', portal: 'On portal' };

function StateWord({ state }: { state: PortalNeedState }) {
  return (
    <span
      className={cn(
        'flex-none rounded-mark px-1.5 py-0.5 text-[12px] font-medium',
        state === 'have' && 'bg-positive-soft text-positive',
        state === 'review' && 'bg-warning-soft text-warning',
        state === 'missing' && 'bg-danger-soft text-danger',
        state === 'portal' && 'bg-surface-sunken text-ink-muted',
      )}
    >
      {WORD[state]}
    </span>
  );
}

function StateIcon({ state }: { state: PortalNeedState }) {
  const cls = 'mt-0.5 h-4 w-4 flex-none';
  if (state === 'have') return <CircleCheck aria-hidden className={cn(cls, 'text-positive')} strokeWidth={1.75} />;
  if (state === 'review') return <Clock aria-hidden className={cn(cls, 'text-warning')} strokeWidth={1.75} />;
  if (state === 'portal') return <MonitorSmartphone aria-hidden className={cn(cls, 'text-ink-muted')} strokeWidth={1.75} />;
  return <CircleDashed aria-hidden className={cn(cls, 'text-danger')} strokeWidth={1.75} />;
}
