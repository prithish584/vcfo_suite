import { inngest } from './client';
import { MIS_NOTES_EVENT, runMisNotes, type MisNotesEvent } from '@/lib/mis/notes/run';

/**
 * MIS "Generate notes" (docs/specs/mis/PLAN.md, section 6). One model call per run; a second click
 * on the same month while a run is going is refused by the route, and the job is safe to retry
 * because it only replaces the month's AI drafts.
 */
export const misNotes = inngest.createFunction(
  { id: 'mis-notes', retries: 1, concurrency: { limit: 2 } },
  { event: MIS_NOTES_EVENT },
  async ({ event, step }) => {
    const data = event.data as Partial<MisNotesEvent>;
    if (!data.monthId || !data.bookId || !data.month) return { skipped: 'invalid_payload' };
    return { result: await step.run('generate', () => runMisNotes(data as MisNotesEvent)) };
  },
);
