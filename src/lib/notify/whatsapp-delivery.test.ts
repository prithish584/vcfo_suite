import { beforeEach, describe, expect, it, vi } from 'vitest';

/** BUG-13: the in-process WhatsApp send reads consent at send time and records what happened. */

let quiet = false;
let recipient: Record<string, unknown> | null = null;
const systemRecordDelivery = vi.fn(async (_row: Record<string, unknown>) => null);
const sendWhatsAppTemplate = vi.fn(async () => ({
  ok: true as const,
  status: 'queued' as const,
  providerMessageId: 'wamid-1',
  templateRef: 'document_delivered_v1',
  toPhone: '+919800000000',
}));
vi.mock('@/db/repositories/profiles', () => ({ systemGetNotifyRecipient: vi.fn(async () => recipient) }));
vi.mock('@/db/repositories/notification-deliveries', () => ({
  systemRecordDelivery: (row: Record<string, unknown>) => systemRecordDelivery(row),
}));
vi.mock('@/db/repositories/notification-prefs', () => ({ systemGetWhatsAppGatePrefs: vi.fn(async () => null) }));
vi.mock('@/lib/notify/prefs-gate', () => ({ quietHoursEnd: () => (quiet ? new Date() : null) }));
vi.mock('@/lib/notify/send-whatsapp', () => ({ sendWhatsAppTemplate: (...a: unknown[]) => sendWhatsAppTemplate(...(a as [])) }));

const { deliverWhatsAppNow } = await import('@/lib/notify/whatsapp-delivery');

const request = {
  engagementId: 'eng-1',
  recipientProfileId: 'p-1',
  event: 'document_delivered' as const,
  variables: { firstName: 'Kiran' },
};

beforeEach(() => {
  vi.clearAllMocks();
  quiet = false;
  recipient = { profileId: 'p-1', name: 'Kiran', email: 'k@x.in', phoneE164: '+919800000000', prefs: null };
});

describe('deliverWhatsAppNow', () => {
  it('sends and records the delivery', async () => {
    await deliverWhatsAppNow(request);
    expect(sendWhatsAppTemplate).toHaveBeenCalledTimes(1);
    expect(systemRecordDelivery).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'queued', providerMessageId: 'wamid-1', channel: 'whatsapp', recipientProfileId: 'p-1' }),
    );
  });

  it('records a quiet-hours skip and sends nothing', async () => {
    quiet = true;
    await deliverWhatsAppNow(request);
    expect(sendWhatsAppTemplate).not.toHaveBeenCalled();
    expect(systemRecordDelivery).toHaveBeenCalledWith(expect.objectContaining({ status: 'skipped', skipReason: 'quiet_hours' }));
  });

  it('records a missing recipient and never throws', async () => {
    recipient = null;
    await deliverWhatsAppNow(request);
    expect(systemRecordDelivery).toHaveBeenCalledWith(expect.objectContaining({ skipReason: 'no_phone' }));
    sendWhatsAppTemplate.mockRejectedValueOnce(new Error('boom'));
    recipient = { profileId: 'p-1', name: 'Kiran', email: 'k@x.in', phoneE164: '+919800000000', prefs: null };
    await expect(deliverWhatsAppNow(request)).resolves.toBeUndefined();
  });
});
