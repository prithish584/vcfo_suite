import 'server-only';

import type { AnyAction } from '../types';
import { createProjectWithClientAction } from './create';

/** Client accounts and projects. Each action is approved on an Ask VCFO card before it runs. */
export const actions: AnyAction[] = [createProjectWithClientAction];
