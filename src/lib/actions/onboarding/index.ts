import 'server-only';

import type { AnyAction } from '../types';
import { importTracker } from './import-tracker';
import { onboardingStatus } from './status';

/** Client onboarding: where onboarding stands (M5, T0), and a tracker read into a preview (M3, T2). */
export const actions: AnyAction[] = [onboardingStatus, importTracker];
