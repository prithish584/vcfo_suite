import { inngest } from '@/jobs/client';
import { inngestCanSend } from '@/jobs/inngest-can-send';
import { mirrorDeps, mirrorOne, type MirrorDeps } from '@/lib/sharepoint/mirror-run';

/**
 * Starts SharePoint upload mirror rows: through Inngest when it can take the event, or in this
 * process when it cannot. It lives apart from the job definitions in src/jobs/sharepoint-mirror.ts,
 * so an upload place never loads the Inngest functions themselves.
 */

export const MIRROR_RUN_EVENT = 'sharepoint/mirror.run';
/** Rows one sweep or one inline batch takes at most, so one busy project cannot hold the process. */
export const MIRROR_BATCH = 25;

export const MIRROR_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The rows in this process, one after another. Never throws. */
export async function runMirrorsInline(ids: readonly string[], deps: MirrorDeps = mirrorDeps): Promise<void> {
  for (const id of ids.slice(0, MIRROR_BATCH)) {
    try {
      await mirrorOne(id, deps);
    } catch (error) {
      console.error('[sharepoint-mirror] inline run failed', id, error instanceof Error ? error.message.slice(0, 200) : error);
    }
  }
}

/**
 * Hands rows to the job, or runs them in this process when Inngest is missing or refuses the event.
 * `schedule` lets a route run them after its response is sent; by default they are not awaited.
 */
export async function queueMirrorRuns(
  ids: readonly string[],
  schedule: (task: () => Promise<void>) => void = (task) => {
    void task();
  },
  deps: MirrorDeps = mirrorDeps,
): Promise<'off' | 'none' | 'queued' | 'inline'> {
  const list = [...new Set(ids)].filter((id) => MIRROR_UUID.test(id));
  if (list.length === 0) return 'none';
  if (!deps.enabled()) return 'off';
  if (inngestCanSend()) {
    try {
      await inngest.send({ name: MIRROR_RUN_EVENT, data: { ids: list.slice(0, MIRROR_BATCH) } });
      return 'queued';
    } catch (error) {
      console.warn('[sharepoint-mirror] inngest unavailable; running inline', error instanceof Error ? error.message.slice(0, 200) : error);
    }
  }
  schedule(() => runMirrorsInline(list, deps));
  return 'inline';
}
