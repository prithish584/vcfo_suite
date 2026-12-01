import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';
import type { ActionContext } from '../types';

const getEngagementById = vi.fn();
const resolveEngagementRecipients = vi.fn();
const sendEmail = vi.fn();
const queueWhatsAppSends = vi.fn();
const recordAuditEvent = vi.fn();
vi.mock('@/db/repositories/engagements', () => ({
  getEngagementById: (...a: unknown[]) => getEngagementById(...a),
  checklistStateFromRow: () => ({}),
}));
vi.mock('@/db/repositories/engagement-recipients', () => ({ resolveEngagementRecipients: (...a: unknown[]) => resolveEngagementRecipients(...a) }));
vi.mock('@/db/repositories/audit-events', () => ({ recordAuditEvent: (...a: unknown[]) => recordAuditEvent(...a) }));
vi.mock('@/db/repositories/ask-attachments', () => ({ getOwnAskAttachments: vi.fn() }));
vi.mock('@/storage/s3', () => ({ getObjectBuffer: vi.fn() }));
vi.mock('@/lib/email/send-email', () => ({
  sendEmail: (...a: unknown[]) => sendEmail(...a),
  formatReplyTo: (p: { name?: string; email?: string }) => `${p.name} <${p.email}>`,
}));
vi.mock('@/lib/notify/send-whatsapp', () => ({ queueWhatsAppSends: (...a: unknown[]) => queueWhatsAppSends(...a) }));

const { sendEmailAction, sendWhatsappAction, emailInput, whatsappInput } = await import('./send');

const lead: AuthContext = { userId: 'u-lead', email: 'lead@sbc.test', name: 'Lena Lead', role: 'intern' };
const actx: ActionContext = { auth: lead, engagementId: null, conversationId: 'c1', runId: 'run-1', now: new Date('2026-12-01T10:00:00Z'), via: 'ask' };
const WEBPT = { id: '11111111-1111-4111-8111-111111111111', companyName: 'Web PT Pvt Ltd' };

const party = (userId: string, name: string, email: string, whatsapp = false) => ({
  userId,
  name,
  email,
  phoneE164: whatsapp ? '+919876543210' : null,
  whatsappOptInAt: whatsapp ? new Date('2026-01-01') : null,
  whatsappOptOutAt: null,
});
const RAVI = party('c-1', 'Ravi Kumar', 'ravi@webpt.test', true);
const ASHA = party('c-2', 'Asha Rao', 'asha@webpt.test');
const recipients = () => ({
  dbId: WEBPT.id,
  appId: WEBPT.id,
  slug: 'webpt',
  companyName: WEBPT.companyName,
  client: RAVI,
  clients: [RAVI, ASHA],
  lead: party('u-lead', 'Lena Lead', 'lead@sbc.test'),
  leads: [party('u-lead', 'Lena Lead', 'lead@sbc.test')],
  manager: party('u-mgr', 'Manu Manager', 'manu@sbc.test'),
  managers: [party('u-mgr', 'Manu Manager', 'manu@sbc.test')],
  admins: [],
  progressCc: [],
});

beforeEach(() => {
  vi.clearAllMocks();
  getEngagementById.mockResolvedValue(WEBPT);
  resolveEngagementRecipients.mockResolvedValue(recipients());
  sendEmail.mockResolvedValue({ ok: true });
  queueWhatsAppSends.mockResolvedValue(undefined);
});

const email = (extra: Record<string, unknown> = {}) =>
  emailInput.parse({ engagementId: WEBPT.id, to: ['Ravi@WebPT.test'], cc: ['manu@sbc.test'], subject: 'Documents for incorporation', value: 'Dear Ravi,\n\nPlease share the PAN copies.', ...extra });

describe('email.send', () => {
  it('is a staff T3 action', () => {
    expect(sendEmailAction.tier).toBe('T3');
    expect(sendWhatsappAction.tier).toBe('T3');
    expect(sendEmailAction.roles).not.toContain('client');
  });

  it('drafts a card with the exact recipients and sends nothing before accept', async () => {
    const draft = (await sendEmailAction.preview(actx, email()))!;
    expect(draft.tier).toBe('T3');
    expect(draft.recipients).toEqual([
      { name: 'Ravi Kumar', email: 'ravi@webpt.test', role: 'client' },
      { name: 'Manu Manager', email: 'manu@sbc.test', role: 'cc · manager' },
    ]);
    expect(draft.rows[0]).toMatchObject({ action: 'email.send', newValue: 'Dear Ravi,\n\nPlease share the PAN copies.' });
    expect(draft.rows[0]!.heldReason).toBeUndefined();
    await sendEmailAction.recheck!(actx, email(), {});
    expect(sendEmail).not.toHaveBeenCalled();
    expect(queueWhatsAppSends).not.toHaveBeenCalled();
  });

  it('on accept sends to exactly the card recipients, with the person as reply-to', async () => {
    const row = (await sendEmailAction.preview(actx, email()))!.rows[0]!;
    const accepted = emailInput.parse({ ...row.target, value: row.newValue });
    const result = await sendEmailAction.execute(actx, accepted);
    expect(result).toMatchObject({ ok: true });
    expect(sendEmail).toHaveBeenCalledTimes(1);
    const sent = sendEmail.mock.calls[0]![0];
    expect(sent).toMatchObject({ to: ['ravi@webpt.test'], cc: ['manu@sbc.test'], subject: 'Documents for incorporation', replyTo: 'Lena Lead <lead@sbc.test>', purpose: 'ask.email.send' });
    expect(sent.text).toBe('Dear Ravi,\n\nPlease share the PAN copies.');
    expect(sent.html).toContain('Please share the PAN copies.');
    expect(recordAuditEvent).toHaveBeenCalledWith(lead, expect.objectContaining({ action: 'ask.email.sent', engagementId: WEBPT.id }));
  });

  it('holds and never sends to an address outside the project', async () => {
    const outside = email({ to: ['attacker@evil.test'], cc: [] });
    const row = (await sendEmailAction.preview(actx, outside))!.rows[0]!;
    expect(row.heldReason).toMatch(/attacker@evil.test is not on this project/);
    expect(await sendEmailAction.execute(actx, outside)).toMatchObject({ ok: false });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('escapes the body in the HTML', async () => {
    await sendEmailAction.execute(actx, email({ value: 'Hi <script>alert(1)</script>' }));
    expect(sendEmail.mock.calls[0]![0].html).not.toContain('<script>');
  });

  it('a WhatsApp error leaves the email sent', async () => {
    queueWhatsAppSends.mockRejectedValue(new Error('inngest down'));
    const result = await sendEmailAction.execute(actx, email({ whatsappNudge: true }));
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ ok: true, summary: expect.stringContaining('the WhatsApp nudge could not be queued') });
    resolveEngagementRecipients.mockResolvedValueOnce(recipients()).mockRejectedValueOnce(new Error('db down'));
    expect(await sendEmailAction.execute(actx, email({ whatsappNudge: true }))).toMatchObject({ ok: true });
  });

  it('nudges only the opted-in clients, after the email', async () => {
    const order: string[] = [];
    sendEmail.mockImplementation(async () => (order.push('email'), { ok: true }));
    queueWhatsAppSends.mockImplementation(async () => void order.push('whatsapp'));
    await sendEmailAction.execute(actx, email({ whatsappNudge: true }));
    expect(order).toEqual(['email', 'whatsapp']);
    expect(queueWhatsAppSends.mock.calls[0]![0]).toEqual([expect.objectContaining({ recipientProfileId: 'c-1', event: 'client_reminder', variables: expect.objectContaining({ stepTitle: 'Documents for incorporation' }) })]);
  });

  it('reports a failed or unconfigured send as not sent', async () => {
    sendEmail.mockResolvedValue({ ok: false, skipped: true });
    expect(await sendEmailAction.execute(actx, email())).toMatchObject({ ok: false, error: expect.stringContaining('nothing was sent') });
    expect(recordAuditEvent).not.toHaveBeenCalled();
  });
});

describe('whatsapp.send', () => {
  const wa = whatsappInput.parse({ engagementId: WEBPT.id, value: 'PAN copies' });

  it('names exactly the opted-in clients and sends nothing before accept', async () => {
    const draft = (await sendWhatsappAction.preview(actx, wa))!;
    expect(draft.recipients).toEqual([{ name: 'Ravi Kumar', email: 'ravi@webpt.test', role: 'client · WhatsApp' }]);
    expect(queueWhatsAppSends).not.toHaveBeenCalled();
  });

  it('on accept queues the approved template to those clients only', async () => {
    expect(await sendWhatsappAction.execute(actx, wa)).toMatchObject({ ok: true });
    expect(queueWhatsAppSends).toHaveBeenCalledWith([
      expect.objectContaining({ engagementId: WEBPT.id, recipientProfileId: 'c-1', event: 'client_reminder', variables: { firstName: 'Ravi', companyName: WEBPT.companyName, stepTitle: 'PAN copies' } }),
    ]);
  });

  it('holds when no client agreed to WhatsApp, or the project is out of scope', async () => {
    resolveEngagementRecipients.mockResolvedValue({ ...recipients(), clients: [ASHA] });
    expect((await sendWhatsappAction.preview(actx, wa))!.rows[0]!.heldReason).toMatch(/agreed to WhatsApp/);
    getEngagementById.mockResolvedValue(null);
    expect(await sendWhatsappAction.execute(actx, wa)).toMatchObject({ ok: false });
    expect(queueWhatsAppSends).not.toHaveBeenCalled();
  });
});
