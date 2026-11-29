import 'server-only';

import { systemGetConversationForSummary, systemSetConversationSummary } from '@/db/repositories/ask-conversations';
import { systemRecordAskUsage } from '@/db/repositories/ask-usage';
import { askConfig } from '@/lib/ask/config';
import { HISTORY_TURNS } from '@/lib/ask/generate';
import { maskIdentityNumbers } from '@/lib/ask/mask';
import { getAskProvider } from '@/lib/ask/provider';

/**
 * The rolling summary of a long conversation. Each question carries its last few turns; everything
 * older reaches the model as this summary. It is written by the `ask-summarise` job after an
 * answer, never inside the request, so a long chat does not make an answer slower.
 */
export const ASK_SUMMARISE_EVENT = 'ask/conversation.summarise';

const SUMMARY_MAX_CHARS = 1200;
const SYSTEM =
  'You keep the running notes of a conversation between a person and an assistant at an accounting and company-secretarial firm. ' +
  'Write the notes as plain sentences, at most 150 words: what the person is working on, which client or project they named, what they asked for, what was decided, and how they want answers given. ' +
  'Keep names of companies and forms exactly. Leave out greetings, and never include identity numbers. Reply with the notes only.';

/** True once enough turns have passed that some are no longer sent with a question. Checked every few turns, not on each one. */
export function summaryDue(totalTurns: number): boolean {
  return totalTurns > HISTORY_TURNS && totalTurns % HISTORY_TURNS < 2;
}

/** Queues the summary. It never throws and never slows the answer; without Inngest it runs in-process. */
export function queueConversationSummary(conversationId: string): void {
  void (async () => {
    try {
      const { inngest } = await import('@/jobs/client');
      await inngest.send({ name: ASK_SUMMARISE_EVENT, data: { conversationId } });
    } catch {
      await summariseConversation(conversationId);
    }
  })().catch((error) => console.error('[ask-memory] summary failed', error instanceof Error ? error.message : error));
}

export async function summariseConversation(conversationId: string): Promise<'written' | 'nothing_new' | 'no_model'> {
  const found = await systemGetConversationForSummary(conversationId, HISTORY_TURNS);
  if (!found || found.turns.length === 0) return 'nothing_new';
  const provider = await getAskProvider();
  if (!provider) return 'no_model';
  const model = askConfig().models.guard;
  const turns = found.turns.map((turn) => `${turn.sender === 'user' ? 'Person' : 'Assistant'}: ${maskIdentityNumbers(turn.text).slice(0, 800)}`).join('\n');
  const result = await provider.complete({
    model,
    maxTokens: 600,
    effort: 'low',
    system: [{ type: 'text', text: SYSTEM }],
    messages: [{ role: 'user', content: `${found.summary ? `Notes so far:\n${found.summary}\n\n` : ''}New turns:\n${turns}` }],
  });
  const text = result.content
    .map((block) => ('text' in block && typeof block.text === 'string' ? block.text : ''))
    .join('')
    .trim();
  await systemRecordAskUsage('summary', [{ model: result.model, calls: 1, usage: result.usage }]).catch((error) => console.error('[ask-memory] usage not recorded', error));
  if (!text) return 'nothing_new';
  await systemSetConversationSummary(conversationId, maskIdentityNumbers(text).slice(0, SUMMARY_MAX_CHARS), found.turns.at(-1)!.createdAt);
  return 'written';
}
