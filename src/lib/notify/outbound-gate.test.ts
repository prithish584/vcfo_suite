// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** The client messages gate (owner, 9 Dec 2026): no client gets email or WhatsApp while it is off. */
const staff = vi.fn(async () => ({ emails: ['Lead@Partner.example', 'ops@sbcllp.in'], phones: ['+91 98765 43210'] }));
vi.mock('@/db/repositories/profiles', () => ({ systemStaffContactSet: () => staff() }));

const { decideOutbound, gateOutbound, purposeIsExempt, resetOutboundGateCache, clientMessagesOn, firmEmailDomains } = await import('./outbound-gate');

const OFF = { CLIENT_MESSAGES: 'off' };
const contacts = { emails: new Set(['lead@partner.example']), phones: new Set(['919876543210']) };

beforeEach(() => {
  vi.stubEnv('CLIENT_MESSAGES', 'off');
  resetOutboundGateCache();
  staff.mockClear();
});
afterEach(() => vi.unstubAllEnvs());

describe('decideOutbound', () => {
  it('lets a firm domain address through, with any case and display name', () => {
    expect(decideOutbound({ channel: 'email', to: ['Priya <Priya+acme@SBCLLP.in>'] }, contacts, OFF)).toMatchObject({ send: true, blocked: [] });
  });

  it('lets a subdomain of a firm domain through, but not a look-alike', () => {
    expect(decideOutbound({ channel: 'email', to: ['a@mail.sbcllp.in'] }, contacts, OFF).send).toBe(true);
    expect(decideOutbound({ channel: 'email', to: ['a@notsbcllp.in'] }, contacts, OFF).send).toBe(false);
  });

  it('lets a staff login on another domain through', () => {
    expect(decideOutbound({ channel: 'email', to: ['lead@partner.example'] }, contacts, OFF).send).toBe(true);
  });

  it('blocks the whole message when any To address is a client', () => {
    const d = decideOutbound({ channel: 'email', to: ['ops@sbcllp.in', 'cfo@acme.example'] }, contacts, OFF);
    expect(d).toMatchObject({ send: false, reason: 'client_messages_off', blocked: ['cfo@acme.example'] });
  });

  it('drops a client from Cc and Bcc and still sends to staff', () => {
    const d = decideOutbound({ channel: 'email', to: ['ops@sbcllp.in'], cc: ['cfo@acme.example', 'lead@partner.example'], bcc: ['x@client.example'] }, contacts, OFF);
    expect(d).toMatchObject({ send: true, cc: ['lead@partner.example'], bcc: [], reason: 'client_messages_off' });
    expect(d.blocked).toEqual(['cfo@acme.example', 'x@client.example']);
  });

  it('sends nothing when there is no To address', () => {
    expect(decideOutbound({ channel: 'email', to: [] }, contacts, OFF).send).toBe(false);
  });

  it('lets only staff phones through on WhatsApp', () => {
    expect(decideOutbound({ channel: 'whatsapp', to: ['+91 98765-43210'] }, contacts, OFF).send).toBe(true);
    expect(decideOutbound({ channel: 'whatsapp', to: ['+919999999999'] }, contacts, OFF).send).toBe(false);
    // A firm email domain never makes a phone number pass.
    expect(decideOutbound({ channel: 'whatsapp', to: ['ops@sbcllp.in'] }, contacts, OFF).send).toBe(false);
  });

  it('lets an exempt purpose through to anyone', () => {
    for (const purpose of ['receivables.summary', 'receivables', 'invoices:due', 'mis.send', 'MIS_late']) {
      expect(decideOutbound({ channel: 'email', to: ['cfo@acme.example'], purpose }, contacts, OFF).send).toBe(true);
    }
    expect(decideOutbound({ channel: 'email', to: ['cfo@acme.example'], purpose: 'misc.note' }, contacts, OFF).send).toBe(false);
    expect(decideOutbound({ channel: 'email', to: ['cfo@acme.example'], purpose: 'reminder.client' }, contacts, OFF).send).toBe(false);
  });

  it('lets everything through only when CLIENT_MESSAGES is exactly on', () => {
    expect(decideOutbound({ channel: 'email', to: ['cfo@acme.example'] }, contacts, { CLIENT_MESSAGES: 'ON ' }).send).toBe(true);
    expect(clientMessagesOn({})).toBe(false);
    expect(clientMessagesOn({ CLIENT_MESSAGES: 'true' })).toBe(false);
  });

  it('reads firm domains and exempt purposes from the environment', () => {
    expect(firmEmailDomains({ FIRM_EMAIL_DOMAINS: '@sbcllp.in, sbctrack.in' })).toEqual(['sbcllp.in', 'sbctrack.in']);
    expect(purposeIsExempt('receivables.summary', { OUTBOUND_EXEMPT_PURPOSES: '' })).toBe(false);
    expect(purposeIsExempt('payroll.slip', { OUTBOUND_EXEMPT_PURPOSES: 'payroll' })).toBe(true);
  });

  it('always lets the Book a demo emails through, whatever the env lists', () => {
    expect(purposeIsExempt('demo_request.confirmation', { OUTBOUND_EXEMPT_PURPOSES: '' })).toBe(true);
    expect(purposeIsExempt('demo_request.notice', { OUTBOUND_EXEMPT_PURPOSES: 'payroll' })).toBe(true);
    expect(purposeIsExempt('demo_requestx', { OUTBOUND_EXEMPT_PURPOSES: '' })).toBe(false);
  });
});

describe('gateOutbound', () => {
  it('reads staff contacts once a minute and normalises them', async () => {
    expect((await gateOutbound({ channel: 'email', to: ['lead@partner.example'] })).send).toBe(true);
    expect((await gateOutbound({ channel: 'whatsapp', to: ['+919876543210'] })).send).toBe(true);
    expect(staff).toHaveBeenCalledTimes(1);
  });

  it('skips the staff lookup when the purpose is exempt', async () => {
    expect((await gateOutbound({ channel: 'email', to: ['cfo@acme.example'], purpose: 'receivables.email' })).send).toBe(true);
    expect(staff).not.toHaveBeenCalled();
  });

  it('fails closed to firm domains when staff contacts cannot be read', async () => {
    staff.mockRejectedValueOnce(new Error('db down'));
    expect((await gateOutbound({ channel: 'email', to: ['lead@partner.example'] })).send).toBe(false);
    expect((await gateOutbound({ channel: 'email', to: ['ops@sbcllp.in'] })).send).toBe(true);
  });

  it('never logs the blocked addresses', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    await gateOutbound({ channel: 'email', to: ['cfo@acme.example'] });
    expect(JSON.stringify(log.mock.calls)).not.toContain('cfo@acme.example');
    log.mockRestore();
  });
});
