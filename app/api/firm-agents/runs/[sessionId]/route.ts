import { NextResponse } from 'next/server';
import { z } from 'zod';

import { requireAnyRole } from '@/auth/guards';
import { actOnFirmAgentRun, readFirmAgentRun } from '@/lib/firm-agents/runs';

const NO_STORE = { 'Cache-Control': 'private, no-store, max-age=0, must-revalidate' };

type RouteContext = { params: Promise<{ sessionId: string }> };

const fail = (status: number, error: string, message?: string) =>
  NextResponse.json({ ok: false, error, ...(message ? { message } : {}) }, { status, headers: NO_STORE });

const actionBody = z.discriminatedUnion('action', [
  z.object({ action: z.literal('allow'), callId: z.string().min(1).max(128) }),
  z.object({ action: z.literal('deny'), callId: z.string().min(1).max(128) }),
  z.object({ action: z.literal('carry_on'), note: z.string().max(1_000).optional() }),
  z.object({ action: z.literal('stop') }),
  z.object({ action: z.literal('save') }),
]);

/**
 * One Firm OS agent run. GET is one look at the session (the card polls it). POST answers the
 * agent: allow or deny a step it asked about (never a submit or a payment), carry on after the
 * person's own step, stop, or save the result it ended with. Staff only, on a client they may open.
 */
export async function GET(_request: Request, context: RouteContext) {
  const auth = await requireAnyRole('admin', 'manager', 'intern');
  if (auth.ok === false) return fail(auth.status, auth.error);
  const { sessionId } = await context.params;
  const out = await readFirmAgentRun(auth.ctx, sessionId);
  if (out.ok === false) return fail(out.status, out.error, out.message);
  return NextResponse.json({ ok: true, run: out.value }, { headers: NO_STORE });
}

export async function POST(request: Request, context: RouteContext) {
  const auth = await requireAnyRole('admin', 'manager', 'intern');
  if (auth.ok === false) return fail(auth.status, auth.error);
  const { sessionId } = await context.params;
  const parsed = actionBody.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail(400, 'invalid_action');
  const out = await actOnFirmAgentRun(auth.ctx, sessionId, parsed.data);
  if (out.ok === false) return fail(out.status, out.error, out.message);
  return NextResponse.json({ ok: true, ...out.value }, { headers: NO_STORE });
}
