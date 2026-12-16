import 'server-only';

import { after } from 'next/server';
import type { AuthContext } from '@/auth/guards';
import { enqueueSharepointMirror, systemDueMirrors, systemMisBookEngagementId, type EnqueueMirrorInput } from '@/db/repositories/sharepoint-mirrors';
import { queueMirrorRuns } from '@/lib/sharepoint/mirror-queue';

export type { EnqueueMirrorInput } from '@/db/repositories/sharepoint-mirrors';

/**
 * The one call an upload place makes after it stores a client document (upload mirror, Dec 2026):
 * it adds the file to the SharePoint outbox and starts the copy. The copy runs after the response,
 * with the app's own token, so the person never waits for SharePoint, and a SharePoint failure
 * never fails the upload. Never throws.
 *
 * Do not call it for a file that came from SharePoint (an evidence crawl, a SharePoint pull), or
 * the file would be copied back.
 */
export async function mirrorUploadToSharepoint(ctx: AuthContext, input: EnqueueMirrorInput | readonly EnqueueMirrorInput[]): Promise<void> {
  try {
    const list = Array.isArray(input) ? (input as readonly EnqueueMirrorInput[]) : [input as EnqueueMirrorInput];
    const ids: string[] = [];
    const projects = new Set<string>();
    for (const one of list) {
      const queued = await enqueueSharepointMirror(ctx, one);
      if (queued) {
        ids.push(queued.id);
        projects.add(queued.engagementId);
      }
    }
    if (ids.length === 0) return;
    // Without Inngest nothing sweeps, so rows of the same project whose retry is due ride along.
    for (const engagementId of projects) ids.push(...(await systemDueMirrors(5, engagementId)));
    await queueMirrorRuns(ids, runAfterResponse);
  } catch (error) {
    console.error('[sharepoint-mirror] could not start the copy', error instanceof Error ? error.message.slice(0, 200) : error);
  }
}

/** Runs the task after the response when inside a request, and straight away (not awaited) elsewhere. */
export function runAfterResponse(task: () => Promise<void>): void {
  try {
    after(task);
  } catch {
    void task();
  }
}

/**
 * Queues an MIS book's uploaded files for the project the book belongs to. A book with no project
 * is skipped. Never throws.
 */
export async function mirrorMisFilesToSharepoint(
  ctx: AuthContext,
  bookId: string,
  month: string,
  files: Array<{ key: string; fileName: string; contentType: string; size: number }>,
): Promise<void> {
  try {
    const engagementId = await systemMisBookEngagementId(bookId);
    if (!engagementId) return;
    const periodDate = /^\d{4}-\d{2}$/.test(month) ? `${month}-01` : null;
    await mirrorUploadToSharepoint(
      ctx,
      files.map((f) => ({ engagementId, area: 'mis' as const, s3Key: f.key, fileName: f.fileName, contentType: f.contentType, sizeBytes: f.size, periodDate })),
    );
  } catch (error) {
    console.error('[sharepoint-mirror] MIS files not queued', error instanceof Error ? error.message.slice(0, 200) : error);
  }
}
