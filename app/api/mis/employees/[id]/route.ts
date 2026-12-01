import { NextResponse } from 'next/server';
import { z } from 'zod';
import { addAlias, markLeft, removeAlias, updateEmployee } from '@/db/repositories/mis';
import { body, denied, guardMis, misError, month, uuid, type RouteContext } from '../../_respond';

/**
 * PATCH /api/mis/employees/:id — one of:
 *   { action: 'update', name?, code?, department?, category?, serviceLineId?, subLine?, fromMonth? }
 *   { action: 'left', month }
 *   { action: 'alias', name }      { action: 'unalias', aliasKey }
 * A change of line, sub-line or department needs `fromMonth`; history keeps the old values.
 */
const Change = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('update'),
    name: z.string().max(200).optional(),
    code: z.string().max(40).nullable().optional(),
    department: z.string().max(80).nullable().optional(),
    category: z.string().max(80).nullable().optional(),
    serviceLineId: uuid.nullable().optional(),
    subLine: z.string().max(80).nullable().optional(),
    fromMonth: month.optional(),
  }),
  z.object({ action: z.literal('left'), month }),
  z.object({ action: z.literal('alias'), name: z.string().min(1).max(200) }),
  z.object({ action: z.literal('unalias'), aliasKey: z.string().min(1).max(200) }),
]);

export async function PATCH(request: Request, context: RouteContext) {
  const guard = await guardMis();
  if (guard.ok === false) return denied(guard);
  const { id } = await context.params;
  try {
    const change = await body(request, Change);
    if (change.action === 'left') await markLeft(guard.ctx, id, change.month);
    else if (change.action === 'alias') await addAlias(guard.ctx, id, change.name);
    else if (change.action === 'unalias') await removeAlias(guard.ctx, id, change.aliasKey);
    else {
      const { action: _a, ...patch } = change;
      return NextResponse.json({ employee: await updateEmployee(guard.ctx, id, patch) });
    }
    return NextResponse.json({ ok: true });
  } catch (e) {
    return misError(e);
  }
}
