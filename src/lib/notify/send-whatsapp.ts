import 'server-only';

import { readWhatsAppConfig, resolveWhatsAppChannel } from '@/lib/notify/channels';
import type {
  SendWhatsAppDeps,
  WhatsAppSendResult,
} from '@/lib/notify/send-whatsapp-shared';
import { sendViaEum } from '@/lib/notify/send-whatsapp-eum';
import { sendDoubleTickMessage } from '@/lib/notify/send-whatsapp-doubletick';
import { orderedVariables } from '@/lib/notify/templates';
import { isDemoRequest } from '@/lib/demo-request';
import type { NotifyEvent, NotifyRecipient, NotifyVariables, SkipReason } from '@/lib/notify/types';
import { needsActionNow } from '@/lib/notifications/act-now';

/**
 * WhatsApp dispatcher — AWS End User Messaging (Social) by default, or DoubleTick when
 * `WHATSAPP_PROVIDER=doubletick` (receivables v2). With DoubleTick the same approved template name
 * is sent with the event's variables as positional placeholders.
 *
 * Same shape as the email dispatcher (`send-email.ts`): the guards run here,
 * once, and the transport only ever receives a resolved phone number and an
 * approved Meta template name.
 *
 * Contract: this NEVER throws and NEVER blocks email. Every outcome — queued,
 * skipped or failed — comes back as a value the caller writes to
 * `notification_deliveries`. A missing origination number mirrors the email
 * dispatcher's console-skip so local dev and CI never send.
 */

export type {
  WhatsAppSendResult,
  SendWhatsAppDeps,
} from '@/lib/notify/send-whatsapp-shared';

/**
 * Send one pre-approved template to one recipient.
 * Returns a skip result rather than throwing when any guard fails.
 */
export async function sendWhatsAppTemplate(input: {
  recipient: NotifyRecipient;
  event: NotifyEvent;
  variables: NotifyVariables;
  deps?: SendWhatsAppDeps;
}): Promise<WhatsAppSendResult> {
  const config = input.deps?.config ?? readWhatsAppConfig();

  // Demo logins (src/lib/demo-logins.ts): nothing leaves a demo person's request.
  if (!input.deps && (await isDemoRequest())) {
    console.log('[whatsapp] demo login, not sent', input.event);
    return { ok: false, status: 'skipped', skipReason: 'disabled' };
  }

  const decision = resolveWhatsAppChannel({
    recipient: input.recipient,
    event: input.event,
    config,
  });

  if (decision.send === false) {
    if (decision.skipReason === 'disabled') {
      // Mirrors the email dispatcher's console skip.
      console.log('[whatsapp] skipped — not configured', input.event);
    }
    return { ok: false, status: 'skipped', skipReason: decision.skipReason };
  }

  const shared = {
    config,
    event: input.event,
    variables: input.variables,
    toPhone: decision.toPhone,
    templateRef: decision.templateRef,
    deps: input.deps,
  };

  if (config.provider === 'doubletick') {
    const res = await sendDoubleTickMessage({ to: decision.toPhone, templateName: decision.templateRef, variables: orderedVariables(input.event, input.variables) });
    if (res.ok === false) return { ok: false, status: 'failed', error: res.error, errorCode: res.permanent ? 'permanent' : 'transient', templateRef: decision.templateRef, toPhone: decision.toPhone };
    return { ok: true, status: 'queued', providerMessageId: res.messageId ?? '', templateRef: decision.templateRef, toPhone: decision.toPhone };
  }

  return sendViaEum(shared);
}

/**
 * Queue one WhatsApp template onto the background path.
 *
 * Fire-and-forget by design: this is called from request handlers AFTER email
 * has been dispatched, and it never throws. When Inngest is off (no event key) or
 * refuses the event, the message is sent in this process instead, so it is not lost
 * (BUG-13); see `deliverWhatsAppNow`.
 */
export async function queueWhatsAppSend(input: {
  engagementId: string | null;
  recipientProfileId: string;
  event: NotifyEvent;
  variables: NotifyVariables;
  /**
   * Deterministic id for at-most-once delivery. Inngest drops a repeat event
   * with the same id, so a job re-run on the same day cannot double-message.
   */
  dedupeId?: string;
  /**
   * Days from today (India date) to the item's due date, for a due-date nudge: 0 is today,
   * negative is overdue. Decides "act now" (Q8) and urgency in quiet hours (Q10).
   */
  daysToDue?: number | null;
}): Promise<void> {
  // Q8: WhatsApp only for a notice that needs the person to act now. Everything else reaches
  // them by the bell and by email only.
  if (!needsActionNow({ event: input.event, daysToDue: input.daysToDue })) {
    await recordWhatsAppSkip(input, 'not_act_now');
    return;
  }
  // Q10: between 8 PM and 8 AM India time a nudge that is not urgent waits for the 9 AM digest.
  if (await holdWhatsAppForQuietHours(input)) return;
  const request = {
    engagementId: input.engagementId,
    recipientProfileId: input.recipientProfileId,
    event: input.event,
    variables: input.variables,
  };
  const { inngestCanSend } = await import('@/jobs/inngest-can-send');
  if (inngestCanSend()) {
    try {
      const { inngest } = await import('@/jobs/client');
      const { WHATSAPP_SEND_EVENT } = await import('@/jobs/whatsapp-send');
      await inngest.send({
        name: WHATSAPP_SEND_EVENT,
        ...(input.dedupeId ? { id: input.dedupeId } : {}),
        data: request,
      });
      return;
    } catch (err) {
      console.warn('[whatsapp] queue unavailable; sending in this process', input.event, err instanceof Error ? err.message.slice(0, 200) : err);
    }
  }
  const { deliverWhatsAppNow } = await import('@/lib/notify/whatsapp-delivery');
  await deliverWhatsAppNow(request);
}

/**
 * Queue for several recipients at once. Skips anyone without a profile id.
 * Resolves after every enqueue settles; individual failures are swallowed.
 */
export async function queueWhatsAppSends(
  inputs: Array<{
    engagementId: string | null;
    recipientProfileId: string;
    event: NotifyEvent;
    variables: NotifyVariables;
    dedupeId?: string;
    daysToDue?: number | null;
  }>,
): Promise<void> {
  await Promise.all(
    inputs
      .filter((i) => i.recipientProfileId?.trim())
      .map((i) => queueWhatsAppSend(i)),
  );
}

type QueueInput = {
  engagementId: string | null;
  recipientProfileId: string;
  event: NotifyEvent;
  variables: NotifyVariables;
  daysToDue?: number | null;
};

/** One `notification_deliveries` skip row for a nudge that was not queued. Never throws. */
async function recordWhatsAppSkip(input: QueueInput, skipReason: SkipReason): Promise<void> {
  try {
    const { systemRecordDelivery } = await import('@/db/repositories/notification-deliveries');
    await systemRecordDelivery({
      engagementId: input.engagementId,
      recipientProfileId: input.recipientProfileId,
      eventType: input.event,
      channel: 'whatsapp',
      status: 'skipped',
      skipReason,
    });
  } catch (err) {
    console.warn('[whatsapp] could not record the skip', input.event, skipReason, err instanceof Error ? err.message : err);
  }
}

/**
 * Quiet hours (Q10): hold a non-urgent nudge as a line in the person's 9 AM digest email. True
 * when it was held. When the hold cannot be written (no email on file, a database error) the
 * nudge is queued as before, and the job's own per-person quiet hours still apply. Never throws.
 */
async function holdWhatsAppForQuietHours(input: QueueInput, now: Date = new Date()): Promise<boolean> {
  try {
    const { shouldHoldForQuietHours } = await import('@/lib/notifications/quiet-hours');
    if (!shouldHoldForQuietHours({ now, daysToDue: input.daysToDue })) return false;
    const [{ systemGetNotifyRecipient }, { systemRecordNotificationHolds }, { whatsappNoticeTitle }] = await Promise.all([
      import('@/db/repositories/profiles'),
      import('@/db/repositories/notification-holds'),
      import('@/lib/notify/templates'),
    ]);
    const person = await systemGetNotifyRecipient(input.recipientProfileId);
    if (!person?.email?.trim()) return false;
    const written = await systemRecordNotificationHolds([
      {
        toAddress: person.email,
        recipientProfileId: input.recipientProfileId,
        channel: 'whatsapp',
        purpose: input.event,
        title: whatsappNoticeTitle(input.event, input.variables ?? {}),
        heldAt: now,
      },
    ]);
    if (written > 0) console.log('[whatsapp] quiet hours, held for the 9 AM digest', input.event);
    return written > 0;
  } catch (err) {
    console.warn('[whatsapp] could not hold for quiet hours; queueing as before', input.event, err instanceof Error ? err.message : err);
    return false;
  }
}
