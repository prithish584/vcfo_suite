import { NextResponse } from 'next/server';
import { z } from 'zod';

import { requireAnyRole } from '@/auth/guards';
import type { FirmAgentSubject } from '@/lib/firm-agents/config';
import { firmAgentStatus, startFirmAgentRun } from '@/lib/firm-agents/runs';

const NO_STORE = { 'Cache-Control': 'private, no-store, max-age=0, must-revalidate' };

const STEP_ID = /^[a-z]+-\d{1,3}$/;
const OBLIGATION_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
const INSTANCE_ID = /^[A-Za-z0-9:_-]{1,128}$/;

const fail = (status: number, error: string, message?: string) =>
  NextResponse.json({ ok: false, error, ...(message ? { message } : {}) }, { status, headers: NO_STORE });

const subjectBody = z.union([
  z.object({ engagementId: z.string().min(1).max(128), stepId: z.string().regex(STEP_ID) }),
  z.object({ engagementId: z.string().min(1).max(128), obligationId: z.string().regex(OBLIGATION_ID), instanceId: z.string().regex(INSTANCE_ID) }),
]);

function subjectOf(input: z.infer<typeof subjectBody>): FirmAgentSubject {
  return 'stepId' in input ? { kind: 'registration', stepId: input.stepId } : { kind: 'obligation', obligationId: input.obligationId, instanceId: input.instanceId };
}

/**
 * Run on portal (Plan A): the Firm OS agents on the firm's Claude console.
 *
 * GET  ?engagementId=&stepId=  or  ?engagementId=&obligationId=&instanceId=
 *      → { configured, note, agentCode, agentLabel, liveViewUrl, missingSettings, latestSessionId }.
 *      Calls nothing outside the app; it says whether the API key is set.
 * POST { engagementId, stepId } or { engagementId, obligationId, instanceId } → { sessionId }.
 *      Starts the agent with the client's data. Staff only, on a client they may open.
 */
export async function GET(request: Request) {
  const auth = await requireAnyRole('admin', 'manager', 'intern');
  if (auth.ok === false) return fail(auth.status, auth.error);
  const p = new URL(request.url).searchParams;
  const parsed = subjectBody.safeParse({
    engagementId: p.get('engagementId') ?? '',
    ...(p.get('stepId') ? { stepId: p.get('stepId') } : { obligationId: p.get('obligationId') ?? '', instanceId: p.get('instanceId') ?? '' }),
  });
  if (!parsed.success) return fail(400, 'invalid_subject');
  const out = await firmAgentStatus(auth.ctx, parsed.data.engagementId, subjectOf(parsed.data));
  if (out.ok === false) return fail(out.status, out.error, out.message);
  return NextResponse.json({ ok: true, ...out.value }, { headers: NO_STORE });
}

export async function POST(request: Request) {
  const auth = await requireAnyRole('admin', 'manager', 'intern');
  if (auth.ok === false) return fail(auth.status, auth.error);
  const parsed = subjectBody.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail(400, 'invalid_subject');
  const out = await startFirmAgentRun(auth.ctx, parsed.data.engagementId, subjectOf(parsed.data));
  if (out.ok === false) return fail(out.status, out.error, out.message);
  return NextResponse.json({ ok: true, ...out.value }, { status: 201, headers: NO_STORE });
}
