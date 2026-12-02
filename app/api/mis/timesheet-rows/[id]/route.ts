import { NextResponse } from 'next/server';
import { z } from 'zod';
import { updateTimesheetRow } from '@/db/repositories/mis';
import { body, denied, guardMis, misError, type RouteContext } from '../../_respond';

/**
 * PATCH /api/mis/timesheet-rows/:id — change one stored timesheet row without uploading the file
 * again. JSON body, every field optional but at least one given: `gross` (number ≥ 0, or null),
 * `kind` (fte | consultant), `timesheetHours` (number ≥ 0, or null) and `hours` (client column →
 * hours; it replaces all of the row's client hours, and a column at 0 or left out is removed).
 * Column names are trimmed by the repository. When `hours` is given without `timesheetHours`, the total becomes the sum of the new hours.
 * Answers `{ ok: true }`. A bad body is 400 with the field's code; a row in a book the caller may
 * not edit is 404 `not_found`; a row of a discarded upload is 400 `discarded`.
 */
const amount = (code: string) => z.number({ message: code }).finite(code).min(0, code);

const patch = z
  .object({
    gross: amount('bad_gross').nullable().optional(),
    kind: z.enum(['fte', 'consultant'], { message: 'bad_kind' }).optional(),
    timesheetHours: amount('bad_hours').nullable().optional(),
    hours: z
      .record(z.string(), amount('bad_hours'), { message: 'bad_hours' })
      .refine((h) => Object.keys(h).length <= 200, 'too_many_columns')
      .refine((h) => Object.keys(h).every((name) => name.trim().length > 0 && name.trim().length <= 200), 'bad_column')
      .optional(),
  })
  .refine((p) => p.gross !== undefined || p.kind !== undefined || p.timesheetHours !== undefined || p.hours !== undefined, 'nothing_to_change');

export async function PATCH(request: Request, context: RouteContext) {
  const guard = await guardMis();
  if (guard.ok === false) return denied(guard);
  const { id } = await context.params;
  try {
    await updateTimesheetRow(guard.ctx, id, await body(request, patch));
    return NextResponse.json({ ok: true });
  } catch (e) {
    return misError(e);
  }
}
