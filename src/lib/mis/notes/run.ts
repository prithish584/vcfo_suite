import 'server-only';

import { systemNotesContext, systemSaveDraftNotes, systemSetNotesJob } from '@/db/repositories/mis';
import { DEFAULT_NOTES_OPTIONS, generateCfoNotes, type NotesOptions } from './generate';

/**
 * MIS — one "Generate notes" run (PLAN section 6): build the facts, rank the signals, write the
 * drafts, check their numbers and save them, replacing only the month's earlier AI drafts. The
 * card reads progress from the month's `notesJob`. The Inngest job calls this; with no Inngest
 * reachable the route runs it in its own process.
 */

export const MIS_NOTES_EVENT = 'mis/notes.generate';
export type MisNotesEvent = { bookId: string; monthId: string; month: string; options?: NotesOptions; requestedBy: string | null };

export async function runMisNotes(data: MisNotesEvent): Promise<{ notes: number } | { error: string }> {
  const startedAt = new Date().toISOString();
  try {
    await systemSetNotesJob(data.monthId, { status: 'running', startedAt });
    const context = await systemNotesContext(data.monthId);
    if (!context) throw new Error('month_not_found');
    const result = await generateCfoNotes(context.now, context.previous, data.options ?? DEFAULT_NOTES_OPTIONS);
    if (!result) {
      await systemSetNotesJob(data.monthId, { status: 'failed', startedAt, error: 'ai_unavailable' });
      return { error: 'ai_unavailable' };
    }
    await systemSaveDraftNotes(
      data.monthId,
      result.notes.map(({ unmatched: _unmatched, ...n }) => n),
      { model: result.model, promptVersion: result.promptVersion, createdBy: data.requestedBy },
    );
    await systemSetNotesJob(data.monthId, { status: 'done', startedAt });
    return { notes: result.notes.length };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'failed';
    console.error('[mis-notes] run failed', message);
    await systemSetNotesJob(data.monthId, { status: 'failed', startedAt, error: message.slice(0, 200) }).catch(() => undefined);
    return { error: message };
  }
}

/** Queues a run on Inngest; with no Inngest reachable it runs in this process. */
export async function queueMisNotes(data: MisNotesEvent): Promise<'queued' | 'inline'> {
  try {
    const { inngest } = await import('@/jobs/client');
    await inngest.send({ name: MIS_NOTES_EVENT, data });
    return 'queued';
  } catch (error) {
    console.warn('[mis-notes] inngest unavailable; running inline', error instanceof Error ? error.message : error);
    void runMisNotes(data);
    return 'inline';
  }
}
