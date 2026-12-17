import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Who gets which Book a demo email: the firm notice (with the invite when a time was picked) and,
 * only for a new request, the thank-you to the person, which never carries an invite.
 */

const sendEmail = vi.fn();
vi.mock('server-only', () => ({}));
vi.mock('@/lib/email/send-email', () => ({ sendEmail: (...a: unknown[]) => sendEmail(...a) }));
vi.mock('@/db/repositories/demo-requests', () => ({ systemFirmSupportEmail: async () => null }));

const { sendDemoRequestEmails } = await import('./demo-request-send');

const row = { name: 'Asha Rao', email: 'asha@firm.in', company: 'Northwind', phone: '+91 98765 43210', message: null };
const SLOT = '2026-12-21T06:00:00.000Z';
const saved = process.env.DEMO_REQUEST_TO;

type Sent = { to: string | string[]; purpose: string; subject: string; attachments?: unknown[] };
const sent = (purpose: string) => sendEmail.mock.calls.map((c) => c[0] as Sent).filter((m) => m.purpose === purpose);

beforeEach(() => {
  process.env.DEMO_REQUEST_TO = 'info@vcfosuite.com, krishna@sbcllp.in';
  sendEmail.mockReset();
  sendEmail.mockResolvedValue({ ok: true });
});
afterEach(() => {
  process.env.DEMO_REQUEST_TO = saved;
});

describe('sendDemoRequestEmails', () => {
  it('sends the firm the notice with the invite, and the person a thank-you with no invite', async () => {
    await sendDemoRequestEmails({ id: 'req-1', row, slotStart: SLOT, event: 'new', notifyFirm: true });
    const [notice] = sent('demo_request.notice');
    expect(notice?.to).toEqual(['info@vcfosuite.com', 'krishna@sbcllp.in']);
    expect(notice?.attachments).toHaveLength(1);
    const [thanks] = sent('demo_request.confirmation');
    expect(thanks?.to).toBe('asha@firm.in');
    expect(thanks?.subject).toBe('Welcome to VCFO Suite: thank you for requesting a demo');
    expect(thanks?.attachments).toBeUndefined();
  });

  it('sends the person nothing when the time is moved or cleared', async () => {
    await sendDemoRequestEmails({ id: 'req-1', row, slotStart: SLOT, event: 'moved', notifyFirm: true });
    await sendDemoRequestEmails({ id: 'req-1', row, slotStart: null, event: 'cancelled', notifyFirm: false, previousSlot: SLOT });
    expect(sent('demo_request.confirmation')).toHaveLength(0);
    expect(sent('demo_request.notice')).toHaveLength(1);
  });
});
