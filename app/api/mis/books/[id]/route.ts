import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getDraftMonth, updateBookSettings } from '@/db/repositories/mis';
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
    return NextResponse.json(await getDraftMonth(guard.ctx, id, m));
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
