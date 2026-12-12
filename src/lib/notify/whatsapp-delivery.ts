import 'server-only';

import type { RecordDeliveryInput } from '@/db/repositories/notification-deliveries';
import type { WhatsAppSendResult } from '@/lib/notify/send-whatsapp-shared';
import type { NotifyEvent, NotifyVariables } from '@/lib/notify/types';

/** One queued WhatsApp message, as the `whatsapp-send` job and the in-process send both take it. */
export type WhatsAppSendRequest = {
  engagementId: string | null;
  recipientProfileId: string;
  event: NotifyEvent;
  variables: NotifyVariables;
};

/** The `notification_deliveries` row for one send's result. The job and the in-process send share it. */
export function whatsappDeliveryRow(
  request: WhatsAppSendRequest,
  recipientProfileId: string,
  result: WhatsAppSendResult,
): RecordDeliveryInput {
  return {
    engagementId: request.engagementId,
    recipientProfileId,
    eventType: request.event,
    channel: 'whatsapp',
    toAddress: 'toPhone' in result ? (result.toPhone ?? null) : null,
    // The approved Meta template name; the column is text and only ever held a template reference.
    templateSid: 'templateRef' in result ? (result.templateRef ?? null) : null,
    providerMessageId: result.ok ? result.providerMessageId : null,
    status: result.status,
    skipReason: result.status === 'skipped' ? result.skipReason : null,
    errorCode: result.status === 'failed' ? (result.errorCode ?? null) : null,
  };
}

/**
 * Sends one message in this process, for when Inngest is off or refuses the event (BUG-13): the
 * message was lost before. It reads consent at send time as the job does. It cannot wait out the
 * person's quiet hours, so inside them it records a `quiet_hours` skip and logs it. There is no
 * retry. Never throws.
 */
export async function deliverWhatsAppNow(request: WhatsAppSendRequest): Promise<void> {
  try {
    const [{ systemGetNotifyRecipient }, { systemRecordDelivery }, { systemGetWhatsAppGatePrefs }, { quietHoursEnd }, { sendWhatsAppTemplate }] =
      await Promise.all([
        import('@/db/repositories/profiles'),
        import('@/db/repositories/notification-deliveries'),
        import('@/db/repositories/notification-prefs'),
        import('@/lib/notify/prefs-gate'),
        import('@/lib/notify/send-whatsapp'),
      ]);
    const base = {
      engagementId: request.engagementId,
      recipientProfileId: request.recipientProfileId,
      eventType: request.event,
      channel: 'whatsapp' as const,
      status: 'skipped' as const,
    };
    if (quietHoursEnd(await systemGetWhatsAppGatePrefs(request.recipientProfileId))) {
      console.log('[whatsapp] quiet hours, not sent (no background queue)', request.event);
      await systemRecordDelivery({ ...base, skipReason: 'quiet_hours' });
      return;
    }
    const recipient = await systemGetNotifyRecipient(request.recipientProfileId);
    if (!recipient) {
      await systemRecordDelivery({ ...base, skipReason: 'no_phone' });
      return;
    }
    const result = await sendWhatsAppTemplate({ recipient, event: request.event, variables: request.variables ?? {} });
    await systemRecordDelivery(whatsappDeliveryRow(request, recipient.profileId, result));
  } catch (err) {
    console.error('[whatsapp] in-process send failed', request.event, err);
  }
}
