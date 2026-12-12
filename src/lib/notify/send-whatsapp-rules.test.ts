import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Q8 and Q10 at the one WhatsApp entry point (`queueWhatsAppSend`):
 *  - a notice that does not need the person to act now is not queued; a skip row says why;
 *  - in quiet hours (8 PM to 8 AM India time) a nudge that is not due today is held for the
 *    9 AM digest email instead of queued;
 *  - if the hold cannot be written, the nudge is queued as before.
 */

const deliverWhatsAppNow = vi.fn(async () => undefined);
vi.mock('@/lib/notify/whatsapp-delivery', () => ({ deliverWhatsAppNow: (...a: unknown[]) => deliverWhatsAppNow(...(a as [])) }));
vi.mock('@/jobs/inngest-can-send', () => ({ inngestCanSend: () => false }));
const recordDelivery = vi.fn(async () => undefined);
vi.mock('@/db/repositories/notification-deliveries', () => ({ systemRecordDelivery: (...a: unknown[]) => recordDelivery(...(a as [])) }));
const getRecipient = vi.fn(async () => ({ email: 'kiran@acme.example' }));
vi.mock('@/db/repositories/profiles', () => ({ systemGetNotifyRecipient: (...a: unknown[]) => getRecipient(...(a as [])) }));
const recordHolds = vi.fn(async (rows: unknown[]) => rows.length);
vi.mock('@/db/repositories/notification-holds', () => ({ systemRecordNotificationHolds: (rows: unknown[]) => recordHolds(rows) }));

const { queueWhatsAppSend } = await import('@/lib/notify/send-whatsapp');

const NIGHT = new Date('2026-12-12T16:30:00Z'); // 22:00 India time
const DAY = new Date('2026-12-12T06:30:00Z'); // 12:00 India time
const base = { engagementId: 'eng-1', recipientProfileId: '11111111-1111-4111-8111-111111111111', variables: { firstName: 'Kiran' } };

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('NOTIFICATION_QUIET_HOURS', 'on');
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(DAY);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('act now only (Q8)', () => {
  it.each(['document_delivered', 'coi_issued'] as const)('%s is not sent by WhatsApp', async (event) => {
    await queueWhatsAppSend({ ...base, event });
    expect(deliverWhatsAppNow).not.toHaveBeenCalled();
    expect(recordDelivery).toHaveBeenCalledWith(expect.objectContaining({ eventType: event, channel: 'whatsapp', status: 'skipped', skipReason: 'not_act_now' }));
  });

  it('a due date still days away is not sent', async () => {
    await queueWhatsAppSend({ ...base, event: 'compliance_due_monthly', daysToDue: 5 });
    expect(deliverWhatsAppNow).not.toHaveBeenCalled();
    expect(recordDelivery).toHaveBeenCalledWith(expect.objectContaining({ skipReason: 'not_act_now' }));
  });

  it.each([
    ['client_reminder', undefined],
    ['compliance_overdue', -3],
    ['compliance_due_monthly', 0],
    ['welcome', undefined],
  ] as const)('%s goes in the day', async (event, daysToDue) => {
    await queueWhatsAppSend({ ...base, event, daysToDue });
    expect(deliverWhatsAppNow).toHaveBeenCalledTimes(1);
    expect(recordDelivery).not.toHaveBeenCalled();
  });
});

describe('quiet hours (Q10)', () => {
  beforeEach(() => {
    vi.setSystemTime(NIGHT);
  });

  it('holds an act-now nudge that is not due today for the 9 AM digest', async () => {
    await queueWhatsAppSend({ ...base, event: 'client_reminder', variables: { firstName: 'Kiran', stepTitle: 'Documents for incorporation' } });
    expect(deliverWhatsAppNow).not.toHaveBeenCalled();
    expect(recordHolds).toHaveBeenCalledWith([
      expect.objectContaining({ toAddress: 'kiran@acme.example', recipientProfileId: base.recipientProfileId, channel: 'whatsapp', purpose: 'client_reminder' }),
    ]);
  });

  it('holds an overdue nudge too: the morning is soon enough', async () => {
    await queueWhatsAppSend({ ...base, event: 'compliance_overdue', daysToDue: -1 });
    expect(deliverWhatsAppNow).not.toHaveBeenCalled();
    expect(recordHolds).toHaveBeenCalledTimes(1);
  });

  it('sends a nudge about an item due today at once', async () => {
    await queueWhatsAppSend({ ...base, event: 'compliance_due_quarterly', daysToDue: 0 });
    expect(deliverWhatsAppNow).toHaveBeenCalledTimes(1);
    expect(recordHolds).not.toHaveBeenCalled();
  });

  it('queues as before when the person has no email for the digest', async () => {
    getRecipient.mockResolvedValueOnce({ email: '' });
    await queueWhatsAppSend({ ...base, event: 'client_reminder' });
    expect(deliverWhatsAppNow).toHaveBeenCalledTimes(1);
  });

  it('queues as before when the hold cannot be written', async () => {
    recordHolds.mockRejectedValueOnce(new Error('db down'));
    await queueWhatsAppSend({ ...base, event: 'client_reminder' });
    expect(deliverWhatsAppNow).toHaveBeenCalledTimes(1);
  });

  it('holds nothing when the switch is off', async () => {
    vi.stubEnv('NOTIFICATION_QUIET_HOURS', 'off');
    await queueWhatsAppSend({ ...base, event: 'client_reminder' });
    expect(deliverWhatsAppNow).toHaveBeenCalledTimes(1);
    expect(recordHolds).not.toHaveBeenCalled();
  });
});
