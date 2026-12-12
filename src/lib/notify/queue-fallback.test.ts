import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * BUG-13: with Inngest off (no event key), the WhatsApp and staff-alert queues handed their events
 * to `inngest.send`, which threw, and the message was lost. Now they send in this process, as the
 * compliance regenerate already did.
 */

const send = vi.fn(async () => ({ ids: ['e1'] }));
vi.mock('@/jobs/client', () => ({ inngest: { send: (...a: unknown[]) => send(...(a as [])) } }));
vi.mock('@/jobs/whatsapp-send', () => ({ WHATSAPP_SEND_EVENT: 'whatsapp/send.requested' }));
const deliverWhatsAppNow = vi.fn(async () => undefined);
vi.mock('@/lib/notify/whatsapp-delivery', () => ({ deliverWhatsAppNow: (...a: unknown[]) => deliverWhatsAppNow(...(a as [])) }));
const sendStaffAlertNow = vi.fn(async () => 1);
vi.mock('@/lib/notify/staff-alerts-send', () => ({ sendStaffAlertNow: (...a: unknown[]) => sendStaffAlertNow(...(a as [])) }));

const { queueWhatsAppSend } = await import('@/lib/notify/send-whatsapp');
const { queueStaffAlert } = await import('@/lib/notify/staff-alerts');

const message = {
  engagementId: 'eng-1',
  recipientProfileId: '11111111-1111-4111-8111-111111111111',
  event: 'document_delivered' as const,
  variables: { firstName: 'Kiran' },
};
const alert = { kind: 'approval' as const, engagementDbId: 'db-1', stepIds: ['reg-1'] };

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('INNGEST_EVENT_KEY', '');
  vi.stubEnv('INNGEST_DEV', '');
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe('with Inngest off', () => {
  it('sends the WhatsApp message in this process', async () => {
    await queueWhatsAppSend(message);
    expect(send).not.toHaveBeenCalled();
    expect(deliverWhatsAppNow).toHaveBeenCalledWith(message);
  });

  it('sends the staff alert in this process', async () => {
    await queueStaffAlert(alert);
    expect(send).not.toHaveBeenCalled();
    expect(sendStaffAlertNow).toHaveBeenCalledWith(alert);
  });
});

describe('with Inngest on', () => {
  beforeEach(() => {
    vi.stubEnv('INNGEST_EVENT_KEY', 'test-key');
  });

  it('queues both and sends nothing in this process', async () => {
    await queueWhatsAppSend({ ...message, dedupeId: 'd1' });
    await queueStaffAlert(alert);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ id: 'd1', name: 'whatsapp/send.requested', data: message }));
    expect(deliverWhatsAppNow).not.toHaveBeenCalled();
    expect(sendStaffAlertNow).not.toHaveBeenCalled();
  });

  it('falls back to this process when Inngest refuses the event', async () => {
    send.mockRejectedValueOnce(new Error('401')).mockRejectedValueOnce(new Error('401'));
    await queueWhatsAppSend(message);
    await queueStaffAlert(alert);
    expect(deliverWhatsAppNow).toHaveBeenCalledTimes(1);
    expect(sendStaffAlertNow).toHaveBeenCalledTimes(1);
  });
});
