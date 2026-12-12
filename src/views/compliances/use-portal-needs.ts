'use client';

import { useEffect, useMemo } from 'react';
import { useSubjectInputs } from '@/components/compliances/use-compliance-records';
import { useApp } from '@/context/AppContext';
import { getItem } from '@/data/checklist';
import { useRegistrationFacts } from '@/hooks/use-registration-facts';
import {
  obligationNeedSpecs,
  registrationNeedSpecs,
  resolvePortalNeeds,
  type PortalNeedSources,
} from '@/lib/compliance/portal-needs';
import { serviceLineOf } from '@/lib/compliance/service-lines';
import { readProposedDirectors } from '@/lib/incorporation/proposed-directors';

export type PortalNeedsSubject =
  | { kind: 'obligation'; instanceId: string; obligationId: string; authority: string; area: string; name: string }
  | { kind: 'registration'; stepId: string; infoRequired: readonly string[] };

/**
 * PORTAL NEEDS — what the portal asks for on one compliance period or registration (CEO request, Dec 2026).
 *
 * It lists what the government portal asks for: the values (PAN, GSTIN, DIN), the documents and
 * the steps only a person does (sign in, OTP, DSC or EVC, payment, final submit). The rules are in
 * `src/lib/compliance/portal-needs.ts`; this hook only reads what the page can already read. The
 * "What is needed" card (`record-work.tsx`) shows the result with the subject's documents.
 */
export function usePortalNeeds(engagementId: string, subject: PortalNeedsSubject) {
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

  // A caller may pass a new subject object each render; the specs follow its content.
  const specKey =
    subject.kind === 'registration'
      ? `r|${subject.stepId}|${subject.infoRequired.join('|')}`
      : `o|${subject.obligationId}|${subject.authority}|${subject.area}|${subject.name}`;
  const specs = useMemo(() => {
    if (subject.kind === 'registration') return registrationNeedSpecs(subject.stepId, subject.infoRequired);
    const line = serviceLineOf({ obligationId: subject.obligationId, authority: subject.authority, compliance: subject.area, particular: subject.name });
    return obligationNeedSpecs(subject.obligationId, line);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `specKey` is the subject's content.
  }, [specKey]);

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

  return { specs, needs, inputs };
}
