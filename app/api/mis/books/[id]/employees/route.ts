import { NextResponse } from 'next/server';
import { z } from 'zod';
import { createEmployee, listEmployees } from '@/db/repositories/mis';
import { body, denied, guardMis, misError, month, uuid, type RouteContext } from '../../../_respond';

/**
 * GET  /api/mis/books/:id/employees — the employee master.
 * POST /api/mis/books/:id/employees — set a person up once (the new-employee card, or Add).
 */
export async function GET(_request: Request, context: RouteContext) {
  const guard = await guardMis();
  if (guard.ok === false) return denied(guard);
  const { id } = await context.params;
  try {
    return NextResponse.json({ employees: await listEmployees(guard.ctx, id) });
  } catch (e) {
    return misError(e);
  }
}

const NewEmployee = z.object({
  code: z.string().max(40).nullable().optional(),
  name: z.string().min(1, 'name_required').max(200),
  department: z.string().max(80).nullable().optional(),
  category: z.string().max(80).nullable().optional(),
  serviceLineId: uuid.nullable().optional(),
  subLine: z.string().max(80).nullable().optional(),
  fromMonth: month,
  seenAs: z.string().max(200).nullable().optional(),
});

export async function POST(request: Request, context: RouteContext) {
  const guard = await guardMis();
  if (guard.ok === false) return denied(guard);
  const { id } = await context.params;
  try {
    return NextResponse.json({ employee: await createEmployee(guard.ctx, id, await body(request, NewEmployee)) }, { status: 201 });
  } catch (e) {
    return misError(e);
  }
}
