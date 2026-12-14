import { NextResponse } from 'next/server';
import { z } from 'zod';
import { listTdsShares, parsePeriod, requestTdsShares } from '@/db/repositories/tds-certificates';
import { body, denied, guardTds, periodSchema, tdsError, uuid } from '../_respond';

/**
 * GET  /api/compliances/tds-certificates/shares?client= — every certificate email of the client (Approvals and Sent log).
 * POST /api/compliances/tds-certificates/shares — `{ client, fileIds }` or `{ client, allReady: { form, fy, quarter } }`:
 *      puts certificates in Approvals for a manager or admin. Nothing is sent here.
 */
export async function GET(request: Request) {
  const guard = await guardTds();
  if (guard.ok === false) return denied(guard);
  try {
    return NextResponse.json(await listTdsShares(guard.ctx, new URL(request.url).searchParams.get('client') ?? ''));
  } catch (e) {
    return tdsError(e);
  }
}

export async function POST(request: Request) {
  const guard = await guardTds();
  if (guard.ok === false) return denied(guard);
  try {
    const b = await body(request, z.object({ client: z.string().min(1), fileIds: z.array(uuid).max(2000).optional(), allReady: periodSchema.optional() }));
    if (!b.fileIds?.length && !b.allReady) return NextResponse.json({ error: 'nothing_to_share' }, { status: 400 });
    return NextResponse.json(await requestTdsShares(guard.ctx, b.client, b.allReady ? { allReady: parsePeriod(b.allReady) } : { fileIds: b.fileIds }));
  } catch (e) {
    return tdsError(e);
  }
}
