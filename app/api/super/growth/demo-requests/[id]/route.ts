import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAdmin } from '@/auth/guards';
import { parseJsonBody } from '@/lib/api/parse-body';
import { getDemoRequest, setDemoRequestSlot } from '@/db/repositories/demo-requests';
import { publicErrorMessage } from '@/lib/api-error';
import { sendDemoRequestEmails } from '@/lib/growth/demo-request-send';
import { liveDemoBookingConfig } from '@/lib/growth/demo-booking-config';
import { isOfferedSlot, normaliseSlot } from '@/lib/growth/demo-slots';

/**
 * PATCH /api/super/growth/demo-requests/:id — change a demo request's time, or cancel it with
 * `{ slot: null }` (17 Dec 2026). Super admin, or a firm admin with the Growth box (edit). The
 * new time must be on offer and free (409 `slot_taken`). The person gets an email: the new time
 * with the invite, or a cancellation with a Pick a time link. The firm notice is not sent,
 * because the firm made the change.
 */
type RouteContext = { params: Promise<{ id: string }> };

const idSchema = z.string().uuid();
const bodySchema = z.object({ slot: z.string().trim().max(40).nullable() });

export async function PATCH(request: Request, context: RouteContext) {
  const guard = await requireAdmin();
  if (guard.ok === false) return NextResponse.json({ error: guard.error }, { status: guard.status });
  const { id } = await context.params;
  if (!idSchema.safeParse(id).success) return NextResponse.json({ error: 'invalid_id' }, { status: 400 });
  const body = await parseJsonBody(request, bodySchema);
  if (body.ok === false) return NextResponse.json({ error: body.error, issues: body.issues }, { status: 400 });

  let slot: string | null = null;
  if (body.data.slot) {
    slot = normaliseSlot(body.data.slot);
    if (!slot || !isOfferedSlot(slot, new Date(), await liveDemoBookingConfig())) return NextResponse.json({ error: 'That time is not on offer.' }, { status: 400 });
  }
  try {
    const before = await getDemoRequest(guard.ctx, id);
    if (!before) return NextResponse.json({ error: 'Demo request not found' }, { status: 404 });
    if (before.slotStart === slot) return NextResponse.json({ request: before });
    const request_ = await setDemoRequestSlot(guard.ctx, id, slot);
    if (!request_) return NextResponse.json({ error: 'Demo request not found' }, { status: 404 });
    await sendDemoRequestEmails({
      id,
      row: { name: request_.name, email: request_.email, company: request_.company, phone: request_.phone, message: request_.message },
      slotStart: slot,
      event: slot ? (before.slotStart ? 'moved' : 'new') : 'cancelled',
      notifyFirm: false,
      previousSlot: before.slotStart,
    });
    return NextResponse.json({ request: request_ });
  } catch (err) {
    const message = publicErrorMessage(err, 'update_failed');
    if (message === 'slot_taken') return NextResponse.json({ error: 'That time is already booked.', code: 'slot_taken' }, { status: 409 });
    const status = message.includes('super admin') ? 403 : 500;
    return NextResponse.json({ error: message }, { status });
  }
}
