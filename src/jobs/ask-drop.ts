import { inngest } from './client';
import { ASK_DROP_EVENT, atDropStep, dropAssembleStep, dropFinishStep, dropPullStep, dropReadBatch, dropUnpackStep, failAskDrop, readBatches } from '@/lib/ask/drop/run';

/**
 * Ask VCFO drop: the files, folders and ZIPs a lead dropped into the chat, read and sorted into review
 * cards in the background while the person may close the panel. Each stage is its own step, and each
 * batch of up to three files read at once is its own read step, so a retry repeats only what failed
 * and never pays for a file twice (a file already read is skipped). One
 * drop runs at a time per person. The job prepares cards only; it never runs an action.
 */
export const askDrop = inngest.createFunction(
  {
    id: 'ask-drop',
    retries: 1,
    concurrency: { limit: 1, key: 'event.data.profileId' },
    onFailure: async ({ event, error }) => {
      const runId = String((event.data.event.data as { runId?: unknown })?.runId ?? '');
      if (runId) await failAskDrop(runId, error);
    },
  },
  { event: ASK_DROP_EVENT },
  async ({ event, step }) => {
    const runId = String((event.data as { runId?: unknown })?.runId ?? '');
    if (!runId) return { skipped: 'invalid_payload' };
    // A fetch copies the client's SharePoint folder and the app's documents in first; for an upload this does nothing.
    // Each step records its own name when it throws, so the failure says where it happened.
    await step.run('sharepoint', () => atDropStep(runId, 'sharepoint', () => dropPullStep(runId)));
    const toRead = await step.run('unpack', () => atDropStep(runId, 'unpack', () => dropUnpackStep(runId)));
    if (toRead === null) return { runId, skipped: 'not_runnable' };
    for (const batch of readBatches(toRead)) await step.run(`read-${batch[0]}`, () => atDropStep(runId, 'read', () => dropReadBatch(runId, batch)));
    await step.run('assemble', () => atDropStep(runId, 'assemble', () => dropAssembleStep(runId)));
    const finished = await step.run('finish', () => atDropStep(runId, 'finish', () => dropFinishStep(runId)));
    return { runId, status: finished?.status ?? 'skipped' };
  },
);
