import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The Change time route (`app/api/public/demo-booking`): only a signed link moves a slot, only
 * to a time on offer, a taken slot answers 409, and a real change sends the emails.
 */

const systemDemoRequestForLink = vi.fn();
const systemSetDemoSlot = vi.fn();
const sendDemoRequestEmails = vi.fn();
let firmHolidays: string[] = [];

vi.mock('@/db/repositories/demo-requests', () => ({
  systemDemoRequestForLink: (...a: unknown[]) => systemDemoRequestForLink(...a),
  systemSetDemoSlot: (...a: unknown[]) => systemSetDemoSlot(...a),
  systemDemoHolidayDates: async () => firmHolidays,
}));
vi.mock('@/lib/growth/demo-request-send', () => ({
  sendDemoRequestEmails: (...a: unknown[]) => sendDemoRequestEmails(...a),
}));

const { POST } = await import('../../../app/api/public/demo-booking/route');
const { signDemoBookingLink } = await import('./demo-booking-link');
const { demoSlots, istDayKey } = await import('./demo-slots');

const savedSecret = process.env.AUTH_SECRET;
let ip = 0;
function post(body: unknown): Request {
  ip += 1;
  return new Request('https://app.test/api/public/demo-booking', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': `10.0.0.${ip}` },
    body: JSON.stringify(body),
  });
}

const ROW = { id: 'req-1', name: 'Asha', email: 'asha@firm.in', company: 'Northwind', phone: '+91 98765 43210', message: null, slotStart: null };

beforeEach(() => {
  process.env.AUTH_SECRET = 'test-secret';
  firmHolidays = [];
  vi.clearAllMocks();
});
afterEach(() => {
  process.env.AUTH_SECRET = savedSecret;
});

describe('POST /api/public/demo-booking', () => {
  it('refuses a forged or unknown link before touching the slot', async () => {
    const slot = demoSlots(new Date())[0]!;
    const res = await POST(post({ t: 'forged.token-value', slot }));
    expect(res.status).toBe(403);
    systemDemoRequestForLink.mockResolvedValue(null);
    expect((await POST(post({ t: signDemoBookingLink('gone'), slot }))).status).toBe(403);
    expect(systemSetDemoSlot).not.toHaveBeenCalled();
  });

  it('refuses a time that is not on offer', async () => {
    systemDemoRequestForLink.mockResolvedValue(ROW);
    const res = await POST(post({ t: signDemoBookingLink('req-1'), slot: '2020-01-06T05:30:00.000Z' }));
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: 'slot_gone' });
  });

  it('refuses a time on a firm holiday (Firm settings > Holidays)', async () => {
    systemDemoRequestForLink.mockResolvedValue(ROW);
    const slot = demoSlots(new Date())[0]!;
    firmHolidays = [istDayKey(slot)];
    const res = await POST(post({ t: signDemoBookingLink('req-1'), slot }));
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ code: 'slot_gone' });
    expect(systemSetDemoSlot).not.toHaveBeenCalled();
  });

  it('answers 409 when someone else holds the time', async () => {
    systemDemoRequestForLink.mockResolvedValue(ROW);
    systemSetDemoSlot.mockRejectedValue(new Error('slot_taken'));
    const res = await POST(post({ t: signDemoBookingLink('req-1'), slot: demoSlots(new Date())[0]! }));
    expect(res.status).toBe(409);
    expect(sendDemoRequestEmails).not.toHaveBeenCalled();
  });

  it('moves the slot and sends the emails', async () => {
    const [first, second] = demoSlots(new Date());
    systemDemoRequestForLink.mockResolvedValue({ ...ROW, slotStart: first });
    systemSetDemoSlot.mockResolvedValue({ ...ROW, slotStart: second });
    const res = await POST(post({ t: signDemoBookingLink('req-1'), slot: second }));
    expect(res.status).toBe(200);
    expect(systemSetDemoSlot).toHaveBeenCalledWith('req-1', second);
    expect(sendDemoRequestEmails).toHaveBeenCalledWith(expect.objectContaining({ id: 'req-1', slotStart: second, event: 'moved', notifyFirm: true }));
  });

  it('does nothing when the time is the same', async () => {
    const [first] = demoSlots(new Date());
    systemDemoRequestForLink.mockResolvedValue({ ...ROW, slotStart: first });
    expect((await POST(post({ t: signDemoBookingLink('req-1'), slot: first }))).status).toBe(200);
    expect(systemSetDemoSlot).not.toHaveBeenCalled();
    expect(sendDemoRequestEmails).not.toHaveBeenCalled();
  });
});
