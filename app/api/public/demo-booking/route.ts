import { NextResponse } from 'next/server';
import { z } from 'zod';
import { parseJsonBody } from '@/lib/api/parse-body';
import { systemDemoRequestForLink, systemSetDemoSlot } from '@/db/repositories/demo-requests';
import { verifyDemoBookingLink } from '@/lib/growth/demo-booking-link';
import { clientIp, createRateLimiter } from '@/lib/growth/demo-request';
import { sendDemoRequestEmails } from '@/lib/growth/demo-request-send';
import { liveDemoBookingConfig } from '@/lib/growth/demo-booking-config';
import { isOfferedSlot, normaliseSlot } from '@/lib/growth/demo-slots';

/**
 * POST /api/public/demo-booking — picks or changes the time of one demo request from the signed
 * link in the confirmation email (17 Dec 2026). No session: the token
 * (`src/lib/growth/demo-booking-link.ts`) is the only proof, and it names the request. The slot
 * must be on offer now; a slot someone else holds answers 409 `slot_taken`. A real change emails
 * the person a new confirmation with the invite, and tells the firm.
 */
const limiter = createRateLimiter({ limit: 10, windowMs: 10 * 60_000 });

const bodySchema = z.object({ t: z.string().min(10).max(2000), slot: z.string().trim().max(40) });

export async function POST(request: Request) {
  if (!limiter.take(clientIp(request.headers))) {
    return NextResponse.json({ error: 'Too many tries. Try again in a few minutes.' }, { status: 429 });
  }
  const body = await parseJsonBody(request, bodySchema);
  if (body.ok === false) return NextResponse.json({ error: body.error }, { status: 400 });

  const id = verifyDemoBookingLink(body.data.t);
  const current = id ? await systemDemoRequestForLink(id) : null;
  if (!id || !current) {
    return NextResponse.json({ error: 'This link has expired. Reply to our email and we will fix a time.' }, { status: 403 });
  }
  const slot = normaliseSlot(body.data.slot);
  const now = new Date();
  if (!slot || !isOfferedSlot(slot, now, await liveDemoBookingConfig())) {
    return NextResponse.json({ error: 'That time is no longer on offer. Pick another.', code: 'slot_gone' }, { status: 400 });
  }
  if (current.slotStart === slot) return NextResponse.json({ ok: true, slotStart: slot });

  let updated;
  try {
    updated = await systemSetDemoSlot(id, slot);
  } catch (err) {
    if (err instanceof Error && err.message === 'slot_taken') {
      return NextResponse.json({ error: 'Someone just booked that time. Pick another.', code: 'slot_taken' }, { status: 409 });
    }
    console.error('[demo-booking] update failed', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Could not save the time. Try again.' }, { status: 500 });
  }
  if (!updated) return NextResponse.json({ error: 'This link has expired.' }, { status: 403 });

  await sendDemoRequestEmails({
    id,
    row: { name: updated.name, email: updated.email, company: updated.company, phone: updated.phone, message: updated.message },
    slotStart: slot,
    event: current.slotStart ? 'moved' : 'new',
    notifyFirm: true,
  });
  return NextResponse.json({ ok: true, slotStart: slot });
}
