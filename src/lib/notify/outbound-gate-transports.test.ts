// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readWhatsAppConfig, type WhatsAppConfig } from '@/lib/notify/channels';

/**
 * Every transport asks the client messages gate before it sends (src/lib/notify/outbound-gate.ts).
 * With CLIENT_MESSAGES off, a client address must never reach a provider call.
 */
vi.mock('@/db/repositories/profiles', () => ({
  systemStaffContactSet: async () => ({ emails: ['ops@sbcllp.in'], phones: ['+919876543210'] }),
}));
const resend = vi.fn(async () => ({ ok: true }));
const ses = vi.fn(async () => ({ ok: true }));
vi.mock('@/lib/email/send-via-resend', () => ({ sendViaResend: (...a: unknown[]) => resend(...(a as [])) }));
vi.mock('@/lib/email/send-via-ses', () => ({ sendViaSes: (...a: unknown[]) => ses(...(a as [])) }));
vi.mock('@/lib/demo-request', () => ({ isDemoRequest: async () => false, markDemoRequest: async () => undefined }));

const { resetOutboundGateCache, OutboundBlockedError } = await import('./outbound-gate');
const { sendEmailNoLog } = await import('@/lib/email/send-email');
const { graphSendMail, graphSendMailWithLink } = await import('@/lib/outlook/oauth');
const { sendDoubleTickMessage } = await import('./send-whatsapp-doubletick');
const { sendViaEum } = await import('./send-whatsapp-eum');
const { sendWhatsAppCode } = await import('./send-whatsapp-code');

const mail = { subject: 'Hi', html: '<p>Hi</p>', text: 'Hi' };
const dtConfig = { apiKey: 'k', baseUrl: 'https://dt.example', fromNumber: '919000000000', templateLanguage: 'en', receivablesTemplate: '' };

function eumConfig(): WhatsAppConfig {
  const base = readWhatsAppConfig({} as NodeJS.ProcessEnv);
  return { ...base, enabled: true, eum: { ...base.eum, phoneNumberId: 'pn-1', region: 'ap-south-1' } };
}

beforeEach(() => {
  vi.stubEnv('CLIENT_MESSAGES', 'off');
  resetOutboundGateCache();
  resend.mockClear();
  ses.mockClear();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('SES and Resend', () => {
  it('skips a client and sends to staff', async () => {
    expect(await sendEmailNoLog({ ...mail, to: 'cfo@acme.example' })).toMatchObject({ ok: false, skipped: true, error: 'client_messages_off' });
    expect(resend.mock.calls.length + ses.mock.calls.length).toBe(0);
    await sendEmailNoLog({ ...mail, to: 'ops@sbcllp.in', cc: ['cfo@acme.example', 'a+acme@sbcllp.in'] });
    const sent = [...resend.mock.calls, ...ses.mock.calls][0] as unknown as [{ cc?: string[] }];
    expect(sent[0].cc).toEqual(['a+acme@sbcllp.in']);
  });

  it('sends a receivables email to a client', async () => {
    await sendEmailNoLog({ ...mail, to: 'cfo@acme.example', purpose: 'receivables.publish_alert' });
    expect(resend.mock.calls.length + ses.mock.calls.length).toBe(1);
  });
});

describe('Outlook through Graph', () => {
  it('throws before any Graph call for a client, and strips client Cc and Bcc', async () => {
    const fetchSpy = vi.fn(async () => new Response(null, { status: 202 }));
    vi.stubGlobal('fetch', fetchSpy);
    await expect(graphSendMail('token', { ...mail, to: ['cfo@acme.example'] })).rejects.toBeInstanceOf(OutboundBlockedError);
    await expect(graphSendMailWithLink('token', { ...mail, to: ['cfo@acme.example'] })).rejects.toBeInstanceOf(OutboundBlockedError);
    expect(fetchSpy).not.toHaveBeenCalled();

    await graphSendMail('token', { ...mail, to: ['ops@sbcllp.in'], cc: ['cfo@acme.example'], bcc: ['x@client.example'] });
    const body = JSON.parse(String((fetchSpy.mock.calls[0] as unknown as [string, RequestInit])[1].body)) as { message: Record<string, unknown> };
    expect(body.message.ccRecipients).toBeUndefined();
    expect(body.message.bccRecipients).toBeUndefined();
  });

  it('sends an MIS report to a client', async () => {
    const fetchSpy = vi.fn(async () => new Response(null, { status: 202 }));
    vi.stubGlobal('fetch', fetchSpy);
    await graphSendMail('token', { ...mail, to: ['cfo@acme.example'], purpose: 'mis.send' });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});

describe('WhatsApp', () => {
  it('DoubleTick: blocks a client number, sends to staff and to a receivables ping', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ messages: [{ messageId: 'm1' }] }), { status: 200 }));
    expect(await sendDoubleTickMessage({ to: '+919999999999', text: 'hi', config: dtConfig, fetchImpl })).toMatchObject({ ok: false, error: 'client_messages_off' });
    expect(fetchImpl).not.toHaveBeenCalled();
    await sendDoubleTickMessage({ to: '+919876543210', text: 'hi', config: dtConfig, fetchImpl });
    await sendDoubleTickMessage({ to: '+919999999999', text: 'hi', config: dtConfig, fetchImpl, purpose: 'receivables.ping' });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('End User Messaging: skips a client number with client_messages_off', async () => {
    const send = vi.fn(async () => ({ messageId: 'wamid.1' }));
    const res = await sendViaEum({
      config: eumConfig(),
      event: 'client_reminder',
      variables: { firstName: 'Asha', companyName: 'Acme', stepTitle: 'GSTR-3B' } as never,
      toPhone: '+919999999999',
      templateRef: 'client_reminder',
      deps: { createEumClient: async () => send },
    });
    expect(res).toMatchObject({ ok: false, status: 'skipped', skipReason: 'client_messages_off' });
    expect(send).not.toHaveBeenCalled();
  });

  it('sign-in code: goes only to a staff phone', async () => {
    const send = vi.fn(async () => ({ messageId: 'wamid.2' }));
    const env = { WHATSAPP_TEMPLATE_NAME_VERIFY_CODE: 'verify_code' } as unknown as NodeJS.ProcessEnv;
    const deps = { config: eumConfig(), createEumClient: async () => send };
    expect(await sendWhatsAppCode({ toPhone: '+919999999999', code: '123456', deps, env })).toEqual({ ok: false, reason: 'client_messages_off' });
    expect(send).not.toHaveBeenCalled();
    expect(await sendWhatsAppCode({ toPhone: '+919876543210', code: '123456', deps, env })).toEqual({ ok: true });
  });
});
