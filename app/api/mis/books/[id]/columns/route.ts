import { NextResponse } from 'next/server';
import { z } from 'zod';
import { mapTimesheetColumn } from '@/db/repositories/mis';
import { body, denied, guardMis, misError, type RouteContext } from '../../../_respond';

/** PUT /api/mis/books/:id/columns { name, kind, customerName? } — say what a timesheet column is. */
const Column = z.object({
  name: z.string().min(1).max(200),
  kind: z.enum(['customer', 'internal', 'presales'], { message: 'bad_column' }),
  customerName: z.string().max(200).nullable().optional(),
});

export async function PUT(request: Request, context: RouteContext) {
  const guard = await guardMis();
  if (guard.ok === false) return denied(guard);
  const { id } = await context.params;
  try {
    await mapTimesheetColumn(guard.ctx, id, await body(request, Column));
    return NextResponse.json({ ok: true });
  } catch (e) {
    return misError(e);
  }
}
