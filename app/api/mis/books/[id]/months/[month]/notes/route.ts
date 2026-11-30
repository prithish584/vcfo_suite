import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createManualNote, listNotes } from '@/db/repositories/mis';
import { body, denied, guardMis, misError, month, type RouteContext } from '../../../../../_respond';

const CATEGORY = z.enum(['margin', 'lines', 'customers', 'salaries', 'cash', 'checks', 'tax', 'other']);
const FLAG = z.enum(['info', 'needs_decision']);

/**
 * GET  /api/mis/books/:id/months/:month/notes — the month's CFO notes (drafts and accepted) and
 *      the last Generate run, which the card polls while it runs.
 * POST /api/mis/books/:id/months/:month/notes { category, flag, text } — "Write my own".
 */
export async function GET(_request: Request, context: RouteContext<{ id: string; month: string }>) {
  const guard = await guardMis();
  if (guard.ok === false) return denied(guard);
  const { id, month: m } = await context.params;
  try {
    return NextResponse.json(await listNotes(guard.ctx, id, month.parse(m)));
  } catch (e) {
    return misError(e);
  }
}

export async function POST(request: Request, context: RouteContext<{ id: string; month: string }>) {
  const guard = await guardMis();
  if (guard.ok === false) return denied(guard);
  const { id, month: m } = await context.params;
  try {
    const input = await body(request, z.object({ category: CATEGORY, flag: FLAG, text: z.string().max(600) }));
    return NextResponse.json({ note: await createManualNote(guard.ctx, id, month.parse(m), input) }, { status: 201 });
  } catch (e) {
    return misError(e);
  }
}
