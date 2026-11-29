import { inngest } from './client';
import { ASK_SUMMARISE_EVENT, summariseConversation } from '@/lib/ask/memory/summary';

/**
 * Writes the rolling summary of a long Ask VCFO conversation after an answer. Two answers in the
 * same chat queue one run, and a repeat finds nothing new, so it is safe to retry.
 */
export const askSummarise = inngest.createFunction(
  { id: 'ask-summarise', retries: 1, concurrency: { limit: 2 }, debounce: { key: 'event.data.conversationId', period: '20s' } },
  { event: ASK_SUMMARISE_EVENT },
  async ({ event, step }) => {
    const { conversationId } = event.data as { conversationId?: string };
    if (!conversationId) return { skipped: 'invalid_payload' };
    return { result: await step.run('summarise', () => summariseConversation(conversationId)) };
  },
);
