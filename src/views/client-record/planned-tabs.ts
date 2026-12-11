import { getItem } from '@/data/checklist';
import type { Engagement } from '@/data/engagements';
import { extractItemResponses } from '@/lib/checklist/checklist-responses';
import { parseDirectorCount } from '@/lib/checklist/checklist-pre1-validation';
import type { ChecklistItemStateSlice } from '@/lib/checklist/checklist-state-key';
import { DOC_PACK_REGISTRY } from '@/lib/doc-pack/registry';
import type { DocPackContext } from '@/lib/doc-pack/types';
import { resolveDirectorDisplayName } from '@/lib/person-name';
import { registrationRows, type RegistrationRow } from '@/views/compliances/registration-rows';

/**
 * What a client that is not incorporated yet will have on its Directors, Registrations and
 * Documents tabs. Pure functions over data the app already holds (the Client Details answers, the
 * registration steps, the document pack list); the tabs draw them greyed.
 */

/** The proposed directors named in the Client Details step (`pre-1`), in order. */
export function plannedDirectors(state: Record<string, ChecklistItemStateSlice> | undefined): string[] {
  const item = getItem('pre-1');
  if (!item) return [];
  const responses = extractItemResponses(item, state?.['pre-1']);
  const count = parseDirectorCount(responses);
  return Array.from({ length: count }, (_, i) => resolveDirectorDisplayName(responses, i + 1)).filter(Boolean);
}

/** The registrations that will apply to this company, in the registration phase's order. */
export function plannedRegistrations(
  engagement: Engagement,
  stateFor: (engagement: Engagement) => Record<string, ChecklistItemStateSlice> | undefined,
  now: Date,
): RegistrationRow[] {
  return registrationRows([engagement], stateFor, now).filter((r) => r.word !== 'Not needed');
}

/** The documents the incorporation produces for this company, each named once. */
export function plannedDocuments(engagement: Engagement): string[] {
  const ctx = { engagement } as unknown as DocPackContext;
  const labels = DOC_PACK_REGISTRY.filter((d) => !d.appliesToEngagement || d.appliesToEngagement(ctx)).map((d) => d.label);
  return [...new Set(labels)];
}
