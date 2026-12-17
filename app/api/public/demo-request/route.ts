import { NextResponse } from 'next/server';
import { parseJsonBody } from '@/lib/api/parse-body';
import { insertPublicDemoRequest } from '@/db/repositories/demo-requests';
import { cleanDemoRequest, clientIp, createRateLimiter, demoRequestSchema, isHoneypotFilled } from '@/lib/growth/demo-request';
import { sendDemoRequestEmails } from '@/lib/growth/demo-request-send';
import { liveDemoBookingConfig } from '@/lib/growth/demo-booking-config';
import { isOfferedSlot, normaliseSlot } from '@/lib/growth/demo-slots';

/**
 * POST /api/public/demo-request — the public "Book a demo" form on /contact and in the Book a
 * demo pop-up (G-30).
 *
 * No session: this is a public route. It validates with zod (400 on bad input), answers a
 * filled honeypot with a quiet 200 and stores nothing, allows five requests per IP per ten
 * minutes in this instance's memory (429 after that), and inserts into `demo_requests`.
 *
 * `slot` is optional: the time picked in the form's second step. It must be one the calendar
 * offers now (`src/lib/growth/demo-slots.ts`, holidays closed, 400 otherwise), and a slot someone else already
 * booked answers 409 `slot_taken` without storing anything, so the form can offer the rest.
 *
 * Then it sends the firm notice and the confirmation (`src/lib/growth/demo-request-send.ts`).
 */
const limiter = createRateLimiter({ limit: 5, windowMs: 10 * 60_000 });

export async function POST(request: Request) {
  if (!limiter.take(clientIp(request.headers))) {
    return NextResponse.json({ error: 'Too many requests. Try again in a few minutes.' }, { status: 429 });
  }
  const body = await parseJsonBody(request, demoRequestSchema);
  if (body.ok === false) {
    return NextResponse.json({ error: body.error, issues: body.issues }, { status: 400 });
  }
  if (isHoneypotFilled(body.data)) {
    return NextResponse.json({ ok: true });
  }

  let slotStart: string | null = null;
  if (body.data.slot) {
    slotStart = normaliseSlot(body.data.slot);
    if (!slotStart || !isOfferedSlot(slotStart, new Date(), await liveDemoBookingConfig())) {
      return NextResponse.json({ error: 'That time is no longer on offer. Pick another.', code: 'slot_gone' }, { status: 400 });
    }
  }

  const row = cleanDemoRequest(body.data);
  let id: string;
  try {
    ({ id } = await insertPublicDemoRequest({ ...row, slotStart }));
  } catch (err) {
    if (err instanceof Error && err.message === 'slot_taken') {
      return NextResponse.json({ error: 'Someone just booked that time. Pick another.', code: 'slot_taken' }, { status: 409 });
    }
    console.error('[demo-request] insert failed', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'Could not send the request. Try again.' }, { status: 500 });
  }

  await sendDemoRequestEmails({ id, row, slotStart, event: 'new', notifyFirm: true });
  return NextResponse.json({ ok: true, slotStart }, { status: 201 });
}
