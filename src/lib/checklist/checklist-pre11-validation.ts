import type { ChecklistItemResponses } from '@/lib/checklist/checklist-responses';
import { isValidPre1Date } from '@/lib/checklist/checklist-pre1-validation';

/**
 * MCA Remarks (`pre-11`). Every field is optional: a SPICe+ form that MCA approves the
 * first time has no remarks, no clarification letter and no resubmission (owner,
 * 2026-12-14). The step only warns when the resubmission date falls before the date the
 * ROC observation was received. A warning never blocks Save or Submit.
 */

export interface Pre11ValidationResult {
  ok: boolean;
  errors: Record<string, string>;
  warnings: Record<string, string>;
}

export const PRE11_RESUBMITTED_BEFORE_OBSERVATION =
  'This date is before the ROC observation date. Check both dates.';

export function validatePre11Responses(responses: ChecklistItemResponses): Pre11ValidationResult {
  const errors: Record<string, string> = {};
  const warnings: Record<string, string> = {};

  const observedOn = (responses.rocObservationReceivedOn ?? '').trim();
  const resubmittedOn = (responses.mcaResubmittedOn ?? '').trim();
  // Both dates are ISO (YYYY-MM-DD), so string order is date order.
  if (isValidPre1Date(observedOn) && isValidPre1Date(resubmittedOn) && resubmittedOn < observedOn) {
    warnings.mcaResubmittedOn = PRE11_RESUBMITTED_BEFORE_OBSERVATION;
  }

  return { ok: Object.keys(errors).length === 0, errors, warnings };
}
