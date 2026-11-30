import { NextResponse } from 'next/server';
import { z } from 'zod';
import { publishMonth } from '@/db/repositories/mis';
import { body, denied, guardMis, misError, month, type RouteContext } from '../../../../../_respond';

/**
 * POST /api/mis/books/:id/months/:month/publish { note? } — "Update": freeze the month as its next
 * version. The book's manager or an admin; refused with `checks_failing` while a check fails.
 */
export async function POST(request: Request, context: RouteContext<{ id: string; month: string }>) {
  const guard = await guardMis();
  if (guard.ok === false) return denied(guard);
  const { id, month: m } = await context.params;
  try {
    const { note } = await body(request, z.object({ note: z.string().max(500).optional() }));
    return NextResponse.json({ version: await publishMonth(guard.ctx, id, month.parse(m), note ?? '') }, { status: 201 });
  } catch (e) {
    return misError(e);
  }
}
