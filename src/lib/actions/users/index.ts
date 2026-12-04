import 'server-only';

import type { AnyAction } from '../types';
import { inviteUserAction } from './invite';

/** Staff accounts. Firm admins only; each action is approved on an Ask VCFO card before it runs. */
export const actions: AnyAction[] = [inviteUserAction];
