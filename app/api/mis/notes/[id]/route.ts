import { NextResponse } from 'next/server';
import { z } from 'zod';
import { updateNote } from '@/db/repositories/mis';
import { body, denied, guardMis, misError, type RouteContext } from '../../_respond';

const change = z.discriminatedUnion('action', [
  z.object({ action: z.literal('accept') }),
  z.object({ action: z.literal('drop') }),
  z.object({
    action: z.literal('edit'),
    text: z.string().max(600),
    category: z.enum(['margin', 'lines', 'customers', 'salaries', 'cash', 'checks', 'tax', 'other']).optional(),
    flag: z.enum(['info', 'needs_decision']).optional(),
  }),
]);

/**
 * PATCH /api/mis/notes/:id { action: accept | drop | edit } — a person's decision on one note. An
 * AI draft whose numbers failed the check is refused with 409 `numbers_unchecked` until edited.
 */
export async function PATCH(request: Request, context: RouteContext) {
  const guard = await guardMis();
  if (guard.ok === false) return denied(guard);
  const { id } = await context.params;
  try {
    return NextResponse.json({ note: await updateNote(guard.ctx, id, await body(request, change)) });
  } catch (e) {
    return misError(e);
  }
}
