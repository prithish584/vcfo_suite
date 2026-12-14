import { NextResponse } from 'next/server';
import { z } from 'zod';
import { decideTdsUpload } from '@/db/repositories/tds-certificates';
import { body, denied, guardTds, tdsError, type RouteContext } from '../../_respond';

/** POST /api/compliances/tds-certificates/uploads/:id — `{ decision: 'apply' | 'discard' }` on a staged zip. */
export async function POST(request: Request, context: RouteContext) {
  const guard = await guardTds();
  if (guard.ok === false) return denied(guard);
  const { id } = await context.params;
  try {
    const { decision } = await body(request, z.object({ decision: z.enum(['apply', 'discard']) }));
    await decideTdsUpload(guard.ctx, id, decision);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return tdsError(e);
  }
}
