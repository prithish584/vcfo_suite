import 'server-only';

import type { AnyAction } from '../types';
import { applyEvidence, readEvidence } from './evidence';
import { importTracker } from './import-tracker';
import { onboardingStatus } from './status';

/**
 * Client onboarding: where onboarding stands (M5, T0), a tracker read into a preview (M3, T2), and
 * compliance filings from the SharePoint evidence folder: the crawl (T1) and its review card (T2).
 */
export const actions: AnyAction[] = [onboardingStatus, importTracker, readEvidence, applyEvidence];
