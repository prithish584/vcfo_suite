import 'server-only';

import type { AnyAction } from '../types';
import { fillStartAction } from './start';

/** Filling a client's steps from its documents. The fill engine itself lives in `src/lib/ask/fill/`. */
export const actions: AnyAction[] = [fillStartAction];
