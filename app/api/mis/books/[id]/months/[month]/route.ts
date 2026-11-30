import { NextResponse } from 'next/server';
import { z } from 'zod';
import { updateMonthChecks } from '@/db/repositories/mis';
import { body, denied, guardMis, misError, month, type RouteContext } from '../../../../_respond';

/** PATCH /api/mis/books/:id/months/:month { tallyNetProfit?, checkNotes? } — the cross-check figure and the notes that explain checks. */
const Patch = z.object({
  tallyNetProfit: z.number().finite().nullable().optional(),
  checkNotes: z.record(z.string().max(40), z.string().max(500)).optional(),
});

export async function PATCH(request: Request, context: RouteContext<{ id: string; month: string }>) {
  const guard = await guardMis();
  if (guard.ok === false) return denied(guard);
  const { id, month: m } = await context.params;
  try {
    await updateMonthChecks(guard.ctx, id, month.parse(m), await body(request, Patch));
    return NextResponse.json({ ok: true });
  } catch (e) {
    return misError(e);
  }
}
