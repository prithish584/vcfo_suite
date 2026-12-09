import type { ComponentType } from 'react';
import type {
  OnboardingCalendarCount,
  OnboardingState,
  OnboardingStepKey,
} from '@/db/repositories/engagement-onboarding';

/**
 * The onboarding page's contract (client onboarding M1). The page reads one `OnboardingState`
 * and renders the steps of the registry (`steps/index.ts`) in order; each step is one component
 * that takes `OnboardingStepProps`. A later milestone adds its step by adding its component and
 * one registry entry, and nothing else.
 */

export type { OnboardingCalendarCount, OnboardingState, OnboardingStepKey };

export type OnboardingStepProps = {
  /** The app id of the engagement; the onboarding API takes it. */
  engagementId: string;
  onboarding: OnboardingState;
  /** Staff who reach the project may change its onboarding. */
  canEdit: boolean;
  /** Admins and managers publish imports and mark the project live. */
  canPublish: boolean;
  /** Reload the onboarding after a change made outside the page's own hook. */
  refresh: () => void;
};

export type OnboardingStepDef = {
  key: OnboardingStepKey;
  title: string;
  Component: ComponentType<OnboardingStepProps>;
};
