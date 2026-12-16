import { inngest } from './client';
import { withRunNow } from './dev-controls';
import { MIRROR_BATCH, MIRROR_RUN_EVENT, MIRROR_UUID as UUID } from '@/lib/sharepoint/mirror-queue';
import { systemDueMirrors } from '@/db/repositories/sharepoint-mirrors';
import { mirrorDeps, mirrorOne, type MirrorDeps, type MirrorOutcome } from '@/lib/sharepoint/mirror-run';

/**
 * The SharePoint upload mirror job (Dec 2026, docs/context/notes/sharepoint.md "Upload mirror").
 * An upload place queues a row in `sharepoint_mirrors`; this job copies the file into the client's
 * SharePoint folder with the app's own token. It writes to SharePoint only, and never deletes.
 *
 * Production has no Inngest keys, so `queueMirrorRuns` (src/lib/sharepoint/mirror-queue.ts) runs the rows in this process when Inngest
 * cannot take the event. A sweep every 15 minutes picks up rows whose retry is due; without Inngest,
 * the next upload or a press of Retry on the project picks them up instead.
 */

export { MIRROR_BATCH, MIRROR_RUN_EVENT, queueMirrorRuns, runMirrorsInline } from '@/lib/sharepoint/mirror-queue';

export interface MirrorStep {
  run<T>(id: string, fn: () => Promise<T>): Promise<T>;
}

export async function mirrorRunHandler({ event, step, deps = mirrorDeps }: { event: { data?: Record<string, unknown> }; step: MirrorStep; deps?: MirrorDeps }) {
  const ids = Array.isArray(event.data?.ids) ? (event.data!.ids as unknown[]).filter((v): v is string => typeof v === 'string' && UUID.test(v)) : [];
  if (ids.length === 0) return { skipped: 'invalid_payload' };
  const outcomes: Record<string, MirrorOutcome> = {};
  for (const id of ids.slice(0, MIRROR_BATCH)) outcomes[id] = await step.run(`mirror-${id}`, () => mirrorOne(id, deps));
  return { outcomes };
}

export const sharepointMirrorRun = inngest.createFunction(
  { id: 'sharepoint-mirror-run', retries: 1, concurrency: { limit: 2 } },
  { event: MIRROR_RUN_EVENT },
  async ({ event, step }) => mirrorRunHandler({ event: event as { data?: Record<string, unknown> }, step: step as unknown as MirrorStep }),
);

export async function mirrorSweepHandler({ step, deps = mirrorDeps }: { step: MirrorStep; deps?: MirrorDeps }) {
  if (!deps.enabled()) return { skipped: 'off' };
  const ids = await step.run('due', () => systemDueMirrors(MIRROR_BATCH));
  for (const id of ids) await step.run(`mirror-${id}`, () => mirrorOne(id, deps));
  return { ran: ids.length };
}

export const sharepointMirrorSweep = inngest.createFunction(
  { id: 'sharepoint-mirror-sweep', retries: 0, concurrency: { limit: 1 } },
  withRunNow('sharepoint-mirror-sweep', 'TZ=Asia/Kolkata */15 * * * *'),
  async ({ step }) => mirrorSweepHandler({ step: step as unknown as MirrorStep }),
);
