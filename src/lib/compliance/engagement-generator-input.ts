import type { ChecklistItemStateSlice } from '@/lib/checklist/checklist-state-key';
import { extractTriggersFromChecklist } from '@/lib/compliance/extract-triggers';
import type { GenerateInstancesInput } from '@/lib/compliance/generate-instances';
import type { ObligationProfile } from '@/lib/compliance/obligation-profile';
import { questionnaireExclusion } from '@/lib/compliance/questionnaire-applicability';
import type { EngagementComplianceTriggers, EntityLegalForm } from '@/lib/compliance/types';

/**
 * THE ONE INPUT BUILDER for the compliance generator.
 *
 * Two copies of the generator run: the server job (`systemGenerateComplianceInstances` in
 * `src/db/repositories/compliance.ts`), which writes `compliance_instances`, and the browser copy
 * (`computeAllFilings` in `compliance-store.ts`), which projects the calendar in the page. Both build
 * their input here, so they read the same dates, the same questionnaire exclusions, the same
 * track-from month and the same compliance profile. This module is pure and safe in the browser: it
 * reads no database.
 */

/** The engagement fields the generator needs, from a database row or from the app `Engagement`. */
export interface GeneratorEngagementFields {
  /** The id the instances carry: the database id on the server, the app id in the browser. */
  id: string;
  entityLegalForm?: string | null;
  incorporationDate?: string | null;
  /** The date the firm expects the certificate; it stands in for the incorporation date until then. */
  expectedCoiOn?: string | null;
  /** The first month the calendar tracks (`engagements.compliance_start_on`); null keeps the look-back. */
  complianceStartOn?: string | null;
  complianceQuestionnaire?: Record<string, unknown> | null;
  /**
   * The project's compliance profile (`engagement_obligations` rows): obligations switched on or off,
   * with their settings. Missing or empty keeps today's behaviour. The server reads it with
   * `systemObligationProfiles`; the app `Engagement` carries it for the browser copy.
   */
  obligationProfile?: ObligationProfile | null;
}

export interface EngagementGeneratorArgs {
  engagement: GeneratorEngagementFields;
  /** `engagements.checklist_state`: the registration steps hold the GST, TAN, PF, ESI and PT dates. */
  checklistState: unknown;
  /** Who owns the generated periods. */
  ownerId: string;
  /** The stored `engagement_compliance_triggers` row, when there is one (server only). */
  storedTriggers?: EngagementComplianceTriggers | null;
  asOfDate?: Date;
}

function checklistOf(state: unknown): Record<string, ChecklistItemStateSlice> {
  return state && typeof state === 'object' && !Array.isArray(state)
    ? (state as Record<string, ChecklistItemStateSlice>)
    : {};
}

/** The legal form as stored; an empty one reads as a company, as the column default does. */
function legalFormOf(value: string | null | undefined): EntityLegalForm {
  return (value || 'company') as EntityLegalForm;
}

/** A date column as "YYYY-MM-DD", or null when it is empty. */
function dateOf(value: string | null | undefined): string | null {
  const trimmed = (value ?? '').trim();
  return trimmed ? trimmed.slice(0, 10) : null;
}

/**
 * The trigger dates for one engagement. The checklist answers come first (pre-12 for the
 * incorporation date, the registration steps for the rest), then the stored trigger row, then the
 * engagement's own incorporation date, and before the certificate the expected COI date.
 */
export function engagementTriggers(
  args: Pick<EngagementGeneratorArgs, 'engagement' | 'checklistState' | 'storedTriggers'>,
): EngagementComplianceTriggers {
  const triggers = extractTriggersFromChecklist(checklistOf(args.checklistState), args.storedTriggers ?? undefined);
  if (!triggers.incorporationDate) {
    triggers.incorporationDate =
      dateOf(args.engagement.incorporationDate) ?? dateOf(args.engagement.expectedCoiOn) ?? null;
  }
  return triggers;
}

/**
 * The generator input for one engagement, or null when it has no incorporation date yet (and no
 * expected COI date), because then there is nothing to date a calendar from.
 *
 * Every statutory compliance for the legal form is generated, registration-led filings start with
 * the company while their registration has no date (`assumeRegistered`), and the questionnaire's
 * exclusions are left out.
 */
export function engagementGeneratorInput(args: EngagementGeneratorArgs): GenerateInstancesInput | null {
  const triggers = engagementTriggers(args);
  if (!triggers.incorporationDate) return null;
  return {
    engagementId: args.engagement.id,
    entityLegalForm: legalFormOf(args.engagement.entityLegalForm),
    triggers,
    ownerId: args.ownerId,
    ...(args.asOfDate ? { asOfDate: args.asOfDate } : {}),
    assumeRegistered: true,
    exclude: questionnaireExclusion(args.engagement.complianceQuestionnaire ?? null),
    trackFrom: dateOf(args.engagement.complianceStartOn),
    profile: args.engagement.obligationProfile ?? null,
  };
}
