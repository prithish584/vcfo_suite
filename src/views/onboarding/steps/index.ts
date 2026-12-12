import { CalendarStep } from '@/views/onboarding/steps/CalendarStep';
import { EvidenceStep } from '@/views/onboarding/steps/EvidenceStep';
import { ImportStep } from '@/views/onboarding/steps/ImportStep';
import { LiveStep } from '@/views/onboarding/steps/LiveStep';
import { PastFilingsStep } from '@/views/onboarding/steps/PastFilingsStep';
import { ProfileStep } from '@/views/onboarding/steps/ProfileStep';
import { RegistrationsStep } from '@/views/onboarding/steps/RegistrationsStep';
import { StartPointStep } from '@/views/onboarding/steps/StartPointStep';
import type { OnboardingStepDef } from '@/views/onboarding/types';

/**
 * The onboarding page's steps, in the order the page shows them. Each step is one component and
 * one entry here; the page itself does not change when a step is added. The keys match the
 * `steps` record on `engagement_onboarding` (`src/db/schema-onboarding.ts`).
 */
export const ONBOARDING_STEPS: readonly OnboardingStepDef[] = [
  { key: 'start', title: 'Start point', Component: StartPointStep },
  { key: 'registrations', title: 'Registrations held', Component: RegistrationsStep },
  { key: 'profile', title: 'Compliance profile', Component: ProfileStep },
  { key: 'calendar', title: 'Build calendar', Component: CalendarStep },
  { key: 'import', title: 'Import tracker', Component: ImportStep },
  { key: 'history', title: 'Past filings (before go-live)', Component: PastFilingsStep },
  { key: 'evidence', title: 'Attach evidence', Component: EvidenceStep },
  { key: 'live', title: 'Mark live', Component: LiveStep },
];
