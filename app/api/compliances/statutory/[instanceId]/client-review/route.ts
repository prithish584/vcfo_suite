import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAnyRole } from '@/auth/guards';
import { parseJsonBody } from '@/lib/api/parse-body';
import { clientReviewStatutory } from '@/db/repositories/compliance-statutory';
import { complianceError } from '../../../_respond';

type RouteContext = { params: Promise<{ instanceId: string }> };

const bodySchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('approve') }),
  z.object({ action: z.literal('query'), note: z.string().trim().min(1).max(500) }),
]);

/**
 * POST /api/compliances/statutory/:instanceId/client-review — the client approves a filing the
 * admin sent to them, or raises a query that goes back to the lead. Clients only, own engagement.
 */
export async function POST(request: Request, context: RouteContext) {
  const guard = await requireAnyRole('client');
  if (guard.ok === false) return NextResponse.json({ error: guard.error }, { status: guard.status });
  const { instanceId } = await context.params;
  const body = await parseJsonBody(request, bodySchema);
  if (body.ok === false) return NextResponse.json({ error: body.error }, { status: body.status });
  try {
    return NextResponse.json({ detail: await clientReviewStatutory(guard.ctx, instanceId, body.data) });
  } catch (e) {
    return complianceError(e);
  }
}
