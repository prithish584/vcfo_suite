import 'server-only';

import type { AnyAction } from '../types';
import { updateRecord } from './update';

export const actions: AnyAction[] = [updateRecord];
