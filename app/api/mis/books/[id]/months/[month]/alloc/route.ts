import { NextResponse } from 'next/server';
import { z } from 'zod';
import { setOhAlloc } from '@/db/repositories/mis';
import { body, denied, guardMis, misError, month, type RouteContext } from '../../../../../_respond';

/** PUT /api/mis/books/:id/months/:month/alloc { alloc: { [serviceLineId]: 0..1 } } — the month's corporate OH %. */
const Alloc = z.object({ alloc: z.record(z.string().uuid('unknown_service_line'), z.number().min(0, 'bad_pct').max(1, 'bad_pct')) });

export async function PUT(request: Request, context: RouteContext<{ id: string; month: string }>) {
  const guard = await guardMis();
  if (guard.ok === false) return denied(guard);
  const { id, month: m } = await context.params;
  try {
    const { alloc } = await body(request, Alloc);
    return NextResponse.json({ alloc: await setOhAlloc(guard.ctx, id, month.parse(m), alloc) });
  } catch (e) {
    return misError(e);
  }
}
