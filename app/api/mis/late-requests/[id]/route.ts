import { NextResponse } from 'next/server';
import { z } from 'zod';
import { decideLateRequest } from '@/db/repositories/mis';
import { body, denied, guardMis, misError, type RouteContext } from '../../_respond';

/**
 * PATCH /api/mis/late-requests/:id — { decisions: { <item key>: 'approved' | 'rejected' } }: an
 * admin's decision on each item of a late entries request. Only the firm-wide admins and the MIS
 * team decide (403 `admin_only`); items left out stay pending.
 */
const schema = z.object({
  decisions: z.record(z.string().max(300), z.enum(['approved', 'rejected'])),
});

export async function PATCH(request: Request, context: RouteContext) {
  const guard = await guardMis();
  if (guard.ok === false) return denied(guard);
  const { id } = await context.params;
  try {
    const input = await body(request, schema);
    return NextResponse.json({ request: await decideLateRequest(guard.ctx, id, input.decisions) });
  } catch (e) {
    return misError(e);
  }
}
