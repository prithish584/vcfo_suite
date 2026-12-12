// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Q10: between 8 PM and 8 AM India time an automatic, non-urgent notification mail is held for
 * the 9 AM digest instead of sent. A mail about an item due today, a mail a person sends, and a
 * code or invite all go at once. If the hold cannot be written, the mail goes as before.
 */
const resend = vi.fn(async () => ({ ok: true }));
const ses = vi.fn(async () => ({ ok: true }));
vi.mock('@/lib/email/send-via-resend', () => ({ sendViaResend: (...a: unknown[]) => resend(...(a as [])) }));
vi.mock('@/lib/email/send-via-ses', () => ({ sendViaSes: (...a: unknown[]) => ses(...(a as [])) }));
vi.mock('@/lib/demo-request', () => ({ isDemoRequest: async () => false, markDemoRequest: async () => undefined }));
vi.mock('@/lib/notify/outbound-gate', () => ({
  CLIENT_MESSAGES_OFF: 'client_messages_off',
  gateOutbound: async (i: { cc?: string[] }) => ({ send: true, cc: i.cc ?? [], blocked: [] }),
}));
const recordHolds = vi.fn(async (rows: unknown[]) => rows.length);
vi.mock('@/db/repositories/notification-holds', () => ({ systemRecordNotificationHolds: (rows: unknown[]) => recordHolds(rows) }));

const { sendEmailNoLog } = await import('./send-email');

const NIGHT = new Date('2026-12-12T16:30:00Z'); // 22:00 India time
const DAY = new Date('2026-12-12T06:30:00Z'); // 12:00 India time
const mail = {
  to: 'Meera Iyer <Meera@sbcllp.in>',
  cc: ['lead@sbcllp.in'],
  subject: 'Acme: GSTR-3B submitted for review',
  html: '<p>x</p>',
  text: 'Meera submitted GSTR-3B for review.',
  purpose: 'progress.step_completed.lead',
};
const sent = () => resend.mock.calls.length + ses.mock.calls.length;

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('NOTIFICATION_QUIET_HOURS', 'on');
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NIGHT);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('sendEmail in quiet hours', () => {
  it('holds a progress mail at night, one hold per To and Cc address', async () => {
    const r = await sendEmailNoLog(mail);
    expect(r).toEqual({ ok: true, held: true });
    expect(sent()).toBe(0);
    expect(recordHolds).toHaveBeenCalledTimes(1);
    const rows = recordHolds.mock.calls[0]![0] as Array<Record<string, unknown>>;
    expect(rows.map((r) => r.toAddress)).toEqual(['Meera@sbcllp.in', 'lead@sbcllp.in']);
    expect(rows[0]).toMatchObject({ channel: 'email', purpose: mail.purpose, title: mail.subject, summary: mail.text });
  });

  it('sends the same mail in the day', async () => {
    vi.setSystemTime(DAY);
    expect(await sendEmailNoLog(mail)).toEqual({ ok: true });
    expect(sent()).toBe(1);
    expect(recordHolds).not.toHaveBeenCalled();
  });

  it('sends a reminder about an item due today at night', async () => {
    const r = await sendEmailNoLog({ ...mail, purpose: 'compliance.reminder', dueDate: '2026-12-12' });
    expect(r.held).toBeUndefined();
    expect(sent()).toBe(1);
  });

  it('holds a reminder about an item due later', async () => {
    expect((await sendEmailNoLog({ ...mail, purpose: 'compliance.reminder', dueDate: '2026-12-15' })).held).toBe(true);
    expect(sent()).toBe(0);
  });

  it.each(['ask.email.send', 'reminder.client', 'welcome', 'credentials.otp', 'digest.morning', undefined])(
    'never holds a mail with purpose %s',
    async (purpose) => {
      await sendEmailNoLog({ ...mail, purpose });
      expect(sent()).toBe(1);
      expect(recordHolds).not.toHaveBeenCalled();
    },
  );

  it('sends the mail when the hold cannot be written', async () => {
    recordHolds.mockRejectedValueOnce(new Error('db down'));
    expect(await sendEmailNoLog(mail)).toEqual({ ok: true });
    expect(sent()).toBe(1);
  });

  it('holds nothing when the switch is off', async () => {
    vi.stubEnv('NOTIFICATION_QUIET_HOURS', 'off');
    await sendEmailNoLog(mail);
    expect(sent()).toBe(1);
    expect(recordHolds).not.toHaveBeenCalled();
  });
});
