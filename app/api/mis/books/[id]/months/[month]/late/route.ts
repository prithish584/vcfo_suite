import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getLateEntries, requestLateApproval } from '@/db/repositories/mis';
import { body, denied, guardMis, misError, month, type RouteContext } from '../../../../../_respond';

/**
 * A closed month's late entries (owner, 7 Dec 2026; `src/db/repositories/mis/late-entries.ts`):
 * GET  …/late — the items changed after the close, each with where it stands, and the requests.
 * POST …/late — { keys, reason }: asks the admins to fold the chosen items into the month's report.
 */
type Ctx = RouteContext<{ id: string; month: string }>;

const schema = z.object({
  keys: z.array(z.string().max(300)).min(1).max(200),
  reason: z.string().max(500),
});

export async function GET(_request: Request, context: Ctx) {
  const guard = await guardMis();
  if (guard.ok === false) return denied(guard);
  const { id, month: m } = await context.params;
  try {
    return NextResponse.json(await getLateEntries(guard.ctx, id, month.parse(m)), { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return misError(e);
  }
}

export async function POST(request: Request, context: Ctx) {
  const guard = await guardMis();
  if (guard.ok === false) return denied(guard);
  const { id, month: m } = await context.params;
  try {
    const input = await body(request, schema);
    return NextResponse.json({ request: await requestLateApproval(guard.ctx, id, month.parse(m), input.keys, input.reason) }, { status: 201 });
  } catch (e) {
    return misError(e);
  }
}
