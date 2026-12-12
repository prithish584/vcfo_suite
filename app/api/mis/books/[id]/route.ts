import { NextResponse } from 'next/server';
import { can } from '@/lib/access/effective';
import { stripMisSnapshot } from '@/lib/access/fields';
import { z } from 'zod';
import { deleteBook, getDraftMonth, updateBookSettings } from '@/db/repositories/mis';
import { body, denied, guardMis, misError, month, uuid, type RouteContext } from '../../_respond';

/**
 * GET   /api/mis/books/:id?month=YYYY-MM — the month as the dashboard shows it before publishing.
 * PATCH /api/mis/books/:id — name, currency, first month, settings; the manager (admins only).
 */
export async function GET(request: Request, context: RouteContext) {
  const guard = await guardMis();
  if (guard.ok === false) return denied(guard);
  const { id } = await context.params;
  try {
    const m = month.parse(new URL(request.url).searchParams.get('month') ?? '');
    const raw = await getDraftMonth(guard.ctx, id, m);
    // Field lock (docs/specs/access-control/ONE-APP.md): client profitability only with its box.
    const draft = raw.snapshot ? { ...raw, snapshot: stripMisSnapshot(guard.ctx, raw.snapshot) } : raw;
    // Access control: per-person pay only for people with the Salaries box (docs/specs/access-control/PLAN.md).
    return NextResponse.json(!draft.splits || can(guard.ctx, 'mis_salaries.view') ? draft : { ...draft, splits: null });
  } catch (e) {
    return misError(e);
  }
}

const Patch = z.object({
  orgName: z.string().min(1).max(200).optional(),
  currency: z.string().length(3).optional(),
  firstMonth: month.nullable().optional(),
  managerUserId: uuid.nullable().optional(),
  settings: z
    .object({
      dsoTargetDays: z.number().int().min(0).max(365).optional(),
      closeDayTarget: z.number().int().min(1).max(31).optional(),
      amountsIn: z.enum(['rupees', 'lakhs', 'crores']).optional(),
      defaultOhAllocation: z.record(z.string(), z.number().min(0).max(1)).optional(),
    })
    .optional(),
});

export async function PATCH(request: Request, context: RouteContext) {
  const guard = await guardMis();
  if (guard.ok === false) return denied(guard);
  const { id } = await context.params;
  try {
    return NextResponse.json({ book: await updateBookSettings(guard.ctx, id, await body(request, Patch)) });
  } catch (e) {
    return misError(e);
  }
}

/**
 * DELETE /api/mis/books/:id { confirmName } — deletes the whole MIS (firm-wide admins only; the
 * name must match). 403 `admin_only`, 400 `name_mismatch`.
 */
export async function DELETE(request: Request, context: RouteContext) {
  const guard = await guardMis();
  if (guard.ok === false) return denied(guard);
  const { id } = await context.params;
  try {
    const { confirmName } = await body(request, z.object({ confirmName: z.string().max(300) }));
    return NextResponse.json(await deleteBook(guard.ctx, id, confirmName));
  } catch (e) {
    return misError(e);
  }
}
