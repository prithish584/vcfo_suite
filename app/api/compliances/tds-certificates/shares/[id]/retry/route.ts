import { NextResponse } from 'next/server';
import { z } from 'zod';
import { retryTdsShare } from '@/db/repositories/tds-certificates';
import { body, denied, guardTds, tdsError, type RouteContext } from '../../../_respond';

/** POST /api/compliances/tds-certificates/shares/:id/retry — `{ client }`: a manager or admin sends a failed email again. */
export async function POST(request: Request, context: RouteContext) {
  const guard = await guardTds();
  if (guard.ok === false) return denied(guard);
  const { id } = await context.params;
  try {
    const { client } = await body(request, z.object({ client: z.string().min(1) }));
    await retryTdsShare(guard.ctx, client, id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return tdsError(e);
  }
}
