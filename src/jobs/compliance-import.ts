import { inngest } from './client';
import { systemFailTrackerImport, systemPublishTrackerChunk } from '@/db/repositories/compliance-imports';

/**
 * The onboarding tracker publish (client onboarding M3). A manager or admin starts it on the
 * onboarding page (`startTrackerPublish`); the job then publishes the import in steps of a few
 * dozen rows (`systemPublishTrackerChunk`). Each step acts as the person who started the publish,
 * builds the calendar first, and writes its progress, so a stopped publish resumes where it was.
 * It writes filing status and details only, and sends no messages.
 *
 * Production has no Inngest keys, so `queueTrackerPublish` runs the same steps in this process
 * when Inngest cannot take the event. The page polls the import while it is publishing.
 */

export const TRACKER_PUBLISH_EVENT = 'onboarding/tracker.publish';

/** One publish takes at most this many steps; a tracker of 5,000 rows needs 125. */
export const TRACKER_PUBLISH_MAX_STEPS = 200;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The steps a handler needs, so a test can drive it with a fake. */
export interface TrackerPublishStep {
  run<T>(id: string, fn: () => Promise<T>): Promise<T>;
}

export async function trackerPublishHandler({ event, step }: { event: { data?: Record<string, unknown> }; step: TrackerPublishStep }) {
  const importId = event.data?.importId;
  if (typeof importId !== 'string' || !UUID.test(importId)) return { skipped: 'invalid_payload' };
  for (let i = 0; i < TRACKER_PUBLISH_MAX_STEPS; i += 1) {
    const result = await step.run(`publish-${i}`, () => systemPublishTrackerChunk(importId));
    if (result.done) return { importId, status: result.status };
  }
  await step.run('too-many-steps', () => systemFailTrackerImport(importId, 'The publish took too many steps. Resume it to carry on.'));
  return { importId, status: 'failed' };
}

export const complianceImportPublish = inngest.createFunction(
  {
    id: 'compliance-import-publish',
    retries: 2,
    concurrency: { limit: 1, key: 'event.data.importId' },
    onFailure: async ({ event, error }) => {
      const importId = (event.data.event.data as { importId?: unknown })?.importId;
      if (typeof importId === 'string') await systemFailTrackerImport(importId, error);
    },
  },
  { event: TRACKER_PUBLISH_EVENT },
  async ({ event, step }) => trackerPublishHandler({ event: event as { data?: Record<string, unknown> }, step: step as unknown as TrackerPublishStep }),
);

/** The job's steps in this process, one after another, for when Inngest is missing. Never throws. */
export async function runTrackerPublishInline(importId: string): Promise<void> {
  try {
    for (let i = 0; i < TRACKER_PUBLISH_MAX_STEPS; i += 1) {
      if ((await systemPublishTrackerChunk(importId)).done) return;
    }
    await systemFailTrackerImport(importId, 'The publish took too many steps. Resume it to carry on.');
  } catch (error) {
    console.error('[compliance-import] inline publish failed', importId, error instanceof Error ? error.message.slice(0, 200) : error);
    await systemFailTrackerImport(importId, error).catch((inner) => console.error('[compliance-import] failure not recorded', inner));
  }
}

/** True when this process can hand an event to Inngest (an event key, or a local dev server). */
function inngestCanSend(): boolean {
  return Boolean(process.env.INNGEST_EVENT_KEY?.trim() || process.env.INNGEST_DEV?.trim());
}

/**
 * Hands a started publish to the job, or runs it in this process when Inngest is missing or
 * refuses the event. A route passes Next's `after`, so the inline run continues once the response
 * is sent; elsewhere the run is simply not awaited.
 */
export async function queueTrackerPublish(
  importId: string,
  schedule: (task: () => Promise<void>) => void = (task) => {
    void task();
  },
): Promise<'queued' | 'inline'> {
  if (inngestCanSend()) {
    try {
      await inngest.send({ name: TRACKER_PUBLISH_EVENT, data: { importId } });
      return 'queued';
    } catch (error) {
      console.warn('[compliance-import] inngest unavailable; publishing inline', error instanceof Error ? error.message.slice(0, 200) : error);
    }
  }
  schedule(() => runTrackerPublishInline(importId));
  return 'inline';
}
