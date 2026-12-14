import { NextResponse } from 'next/server';
import { z } from 'zod';
import { listTdsSharepointZips, parsePeriod, pullTdsFromSharepoint } from '@/db/repositories/tds-certificates';
import { body, denied, guardTds, periodSchema, tdsError } from '../_respond';

/**
 * GET  /api/compliances/tds-certificates/sharepoint?client= — the zips in the client's linked SharePoint folder.
 * POST /api/compliances/tds-certificates/sharepoint — `{ client, itemId, form, fy, quarter, password? }`:
 *      pulls one of those zips and stages it like an upload (the password is never kept).
 */
export async function GET(request: Request) {
  const guard = await guardTds();
  if (guard.ok === false) return denied(guard);
  try {
    return NextResponse.json(await listTdsSharepointZips(guard.ctx, new URL(request.url).searchParams.get('client') ?? ''));
  } catch (e) {
    return tdsError(e);
  }
}

export async function POST(request: Request) {
  const guard = await guardTds();
  if (guard.ok === false) return denied(guard);
  try {
    const b = await body(request, periodSchema.extend({ client: z.string().min(1), itemId: z.string().min(1).max(200), password: z.string().max(200).optional() }));
    const card = await pullTdsFromSharepoint(guard.ctx, { engagementId: b.client, period: parsePeriod(b), itemId: b.itemId, password: b.password ?? null });
    return NextResponse.json(card, { status: 201 });
  } catch (e) {
    return tdsError(e);
  }
}
