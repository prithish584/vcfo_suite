import { NextResponse } from 'next/server';
import { z } from 'zod';
import { decideTdsShares } from '@/db/repositories/tds-certificates';
import { body, denied, guardTds, tdsError, uuid } from '../../_respond';

/**
 * POST /api/compliances/tds-certificates/shares/decide — `{ client, ids, decision: 'approve' | 'reject' }`.
 * Managers and admins only. Approved emails go from the approver's own Outlook after the answer.
 */
export async function POST(request: Request) {
  const guard = await guardTds();
  if (guard.ok === false) return denied(guard);
  try {
    const b = await body(request, z.object({ client: z.string().min(1), ids: z.array(uuid).min(1).max(2000), decision: z.enum(['approve', 'reject']) }));
    return NextResponse.json(await decideTdsShares(guard.ctx, b.client, b.ids, b.decision));
  } catch (e) {
    return tdsError(e);
  }
}
