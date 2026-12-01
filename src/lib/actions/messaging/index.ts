import 'server-only';

import type { AnyAction } from '../types';
import { sendEmailAction, sendWhatsappAction } from './send';

/** Two areas share this folder: the registry loads `email` and `whatsapp` from here. */
export const emailActions: AnyAction[] = [sendEmailAction];
export const whatsappActions: AnyAction[] = [sendWhatsappAction];
