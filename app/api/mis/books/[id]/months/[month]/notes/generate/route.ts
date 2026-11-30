import { NextResponse } from 'next/server';
import { z } from 'zod';
import { startNotesJob } from '@/db/repositories/mis';
import { askFlags } from '@/lib/ask/config';
import { getAskProvider } from '@/lib/ask/provider';
import { queueMisNotes } from '@/lib/mis/notes/run';
import { body, denied, guardMis, misError, month, type RouteContext } from '../../../../../../_respond';

const options = z.object({
  tone: z.enum(['plain', 'board']).default('plain'),
  count: z.number().int().min(1).max(8).default(4),
  focus: z.array(z.enum(['margin', 'lines', 'customers', 'salaries', 'cash', 'checks', 'tax', 'other'])).max(8).default([]),
});

/**
 * POST /api/mis/books/:id/months/:month/notes/generate { tone?, count?, focus? } — queues a
 * Generate run and answers 202; the card polls GET .../notes for the run's progress. Answers 503
 * `ai_unavailable` when no model is set up or the path is switched off, so the card offers only
 * "Write my own", and 409 `notes_running` while a run for the month is still going.
 */
export async function POST(request: Request, context: RouteContext<{ id: string; month: string }>) {
  const guard = await guardMis();
  if (guard.ok === false) return denied(guard);
  const { id, month: m } = await context.params;
  try {
    const opts = await body(request, options);
    const key = month.parse(m);
    if (askFlags().killedPaths.has('mis_notes') || !(await getAskProvider())) return NextResponse.json({ error: 'ai_unavailable' }, { status: 503 });
    const job = await startNotesJob(guard.ctx, id, key);
    const mode = await queueMisNotes({ ...job, options: opts, requestedBy: guard.ctx.userId });
    return NextResponse.json({ status: 'queued', mode }, { status: 202 });
  } catch (e) {
    return misError(e);
  }
}
