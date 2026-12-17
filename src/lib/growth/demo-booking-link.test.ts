import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { demoBookingUrl, signDemoBookingLink, verifyDemoBookingLink } from './demo-booking-link';

const saved = { current: process.env.AUTH_SECRET, previous: process.env.AUTH_SECRET_PREVIOUS };
beforeEach(() => {
  process.env.AUTH_SECRET = 'secret-one';
  delete process.env.AUTH_SECRET_PREVIOUS;
});
afterEach(() => {
  process.env.AUTH_SECRET = saved.current;
  if (saved.previous === undefined) delete process.env.AUTH_SECRET_PREVIOUS;
  else process.env.AUTH_SECRET_PREVIOUS = saved.previous;
});

const NOW = Date.parse('2026-12-17T10:00:00Z');
const DAY = 86_400_000;

describe('demo booking links', () => {
  it('names the request it was signed for', () => {
    const t = signDemoBookingLink('req-1', NOW);
    expect(verifyDemoBookingLink(t, NOW + DAY)).toBe('req-1');
  });

  it('refuses a changed token, a changed id and junk', () => {
    const t = signDemoBookingLink('req-1', NOW);
    const [payload, sig] = t.split('.');
    const other = Buffer.from(JSON.stringify({ r: 'req-2', t: NOW }), 'utf8').toString('base64url');
    expect(verifyDemoBookingLink(`${other}.${sig}`, NOW)).toBeNull();
    expect(verifyDemoBookingLink(`${payload}.${sig}x`, NOW)).toBeNull();
    expect(verifyDemoBookingLink(`${t}.extra`, NOW)).toBeNull();
    expect(verifyDemoBookingLink('req-1', NOW)).toBeNull();
    expect(verifyDemoBookingLink('', NOW)).toBeNull();
  });

  it('expires after 30 days and refuses a token from the future', () => {
    const t = signDemoBookingLink('req-1', NOW);
    expect(verifyDemoBookingLink(t, NOW + 29 * DAY)).toBe('req-1');
    expect(verifyDemoBookingLink(t, NOW + 31 * DAY)).toBeNull();
    expect(verifyDemoBookingLink(signDemoBookingLink('req-1', NOW + DAY), NOW)).toBeNull();
  });

  it('refuses a token signed with another secret, and keeps working after a rotation', () => {
    const t = signDemoBookingLink('req-1', NOW);
    process.env.AUTH_SECRET = 'secret-two';
    expect(verifyDemoBookingLink(t, NOW)).toBeNull();
    process.env.AUTH_SECRET_PREVIOUS = 'secret-one';
    expect(verifyDemoBookingLink(t, NOW)).toBe('req-1');
  });

  it('builds the public page link', () => {
    expect(demoBookingUrl('https://vcfosuite.com/', 'a.b')).toBe('https://vcfosuite.com/demo/time?t=a.b');
  });
});
