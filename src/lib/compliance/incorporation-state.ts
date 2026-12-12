import { coerceStatusCode } from '@/data/checklist';
import { isChecklistStepSequentiallyComplete } from '@/lib/checklist/checklist-step-gate';
import type { ChecklistItemStateSlice } from '@/lib/checklist/checklist-state-key';

/**
 * INCORPORATION STATE — the one read-only answer to "is this company
 * incorporated yet?".
 *
 * Every surface that shows or hides post-COI content (the compliance calendar,
 * the filings register, the super admin's project rail) asks this helper and
 * nothing else, so they can never disagree about the same engagement.
 *
 * Primary rule: `engagements.incorporation_date` is set. That is the column the
 * Inngest compliance job generates from, so "incorporated" here means exactly
 * "instances can exist".
 *
 * Second rule: the engagement started at Registration or Compliance
 * (`stage !== 'Pre-Incorporation'`) — it was incorporated before we met it.
 *
 * Fallback, for a payload that lacks the date: the Certificate of Incorporation
 * step (Pre-12) is terminal in the checklist state, read through the existing
 * sequencing rule (`isChecklistStepSequentiallyComplete`) rather than a second
 * copy of the gate logic.
 *
 * This module only reads. The date is written by the Pre-12 sync and the
 * engagement PATCH route; neither is touched from here.
 */

/** Pre-12 — "Certificate of Incorporation" in `src/data/checklist.ts`. */
export const CERTIFICATE_OF_INCORPORATION_STEP_ID = 'pre-12';

export type IncorporationEngagement = {
  incorporationDate?: string | null;
  /**
   * Start stage. An engagement created at Registration or Compliance never
   * walks through Pre-12, so its stage — not step status — says it is
   * already incorporated.
   */
  stage?: string | null;
};

export type IncorporationChecklistState = Record<
  string,
  ChecklistItemStateSlice | undefined
>;

export function isIncorporated(
  engagement: IncorporationEngagement | null | undefined,
  checklistState?: IncorporationChecklistState | null,
): boolean {
  if (engagement?.incorporationDate?.trim()) return true;
  if (engagement?.stage && engagement.stage !== 'Pre-Incorporation') return true;

  const coi = checklistState?.[CERTIFICATE_OF_INCORPORATION_STEP_ID];
  if (!coi) return false;
  return isChecklistStepSequentiallyComplete(coerceStatusCode(coi.status), coi, CERTIFICATE_OF_INCORPORATION_STEP_ID);
}

/**
 * The incorporation date of a company: the engagement's `incorporation_date`, else the date
 * recorded on the Certificate of Incorporation step (`pre-12` › `dateOfIncorporation`). Null
 * when neither holds a valid ISO date, for example a company that started at Registration.
 * Callers ask `isIncorporated` first; this only reads the date.
 */
export function incorporationDateOf(
  engagement: IncorporationEngagement | null | undefined,
  checklistState?: IncorporationChecklistState | null,
): string | null {
  const iso = (v: unknown): string | null => {
    const t = typeof v === 'string' ? v.trim().slice(0, 10) : '';
    return /^\d{4}-\d{2}-\d{2}$/.test(t) ? t : null;
  };
  return (
    iso(engagement?.incorporationDate) ??
    iso(checklistState?.[CERTIFICATE_OF_INCORPORATION_STEP_ID]?.responses?.dateOfIncorporation)
  );
}

/**
 * Lead-only gate: a project lead sees compliances only for incorporated
 * engagements, and the Compliances nav only while at least one exists.
 * Every other role keeps its full roster (with the pre-COI notice).
 */
export function complianceEngagementsForRole<T extends IncorporationEngagement & { id: string }>(
  role: string | null | undefined,
  engagements: readonly T[],
  stateFor: (engagement: T) => IncorporationChecklistState | undefined,
): T[] {
  if (role !== 'intern') return [...engagements];
  return engagements.filter((e) => isIncorporated(e, stateFor(e) ?? null));
}

/**
 * Every role's gate for registration rows in the command palette: only incorporated
 * engagements carry registrations, because a company
 * has no statutory life before its Certificate of Incorporation. Unlike
 * `complianceEngagementsForRole`, this applies to leads, managers, admins and the super admin
 * alike.
 */
export function incorporatedEngagements<T extends IncorporationEngagement>(
  engagements: readonly T[],
  stateFor: (engagement: T) => IncorporationChecklistState | undefined,
): T[] {
  return engagements.filter((e) => isIncorporated(e, stateFor(e) ?? null));
}
