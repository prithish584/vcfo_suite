import 'server-only';

import type { AuthContext } from '@/auth/guards';
import { listRecentAskMessages } from '@/db/repositories/ask-messages';
import type { PriorTurn } from './loop';

/*
 * The earlier chat turns a run reads, so a follow-up such as "create the project now" is read
 * against the client, emails and cards named before. Both the inline agent and a queued run use it.
 */

/** How many earlier chat turns the loop reads. */
export const PRIOR_TURNS = 20;

/** The earlier turns, without the message being answered when the chat has already saved it. */
export async function priorTurns(ctx: AuthContext, conversationId: string, goal: string): Promise<PriorTurn[]> {
  const recent = await listRecentAskMessages(ctx, conversationId, PRIOR_TURNS + 1).catch(() => []);
  const last = recent.at(-1);
  const earlier = last && last.sender === 'user' && last.text.trim() === goal ? recent.slice(0, -1) : recent;
  return earlier.slice(-PRIOR_TURNS).map((turn) => ({ sender: turn.sender, text: turn.text }));
}

