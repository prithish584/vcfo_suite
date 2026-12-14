import { NextResponse } from 'next/server';
import { z } from 'zod';
import { setTdsFilePan } from '@/db/repositories/tds-certificates';
import { body, denied, guardTds, tdsError, type RouteContext } from '../../../_respond';

/** PUT /api/compliances/tds-certificates/files/:id/pan — `{ pan }` sets the PAN of a held certificate (null clears it). */
export async function PUT(request: Request, context: RouteContext) {
  const guard = await guardTds();
  if (guard.ok === false) return denied(guard);
  const { id } = await context.params;
  try {
    const { pan } = await body(request, z.object({ pan: z.string().max(20).nullable() }));
    await setTdsFilePan(guard.ctx, id, pan);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return tdsError(e);
  }
}
