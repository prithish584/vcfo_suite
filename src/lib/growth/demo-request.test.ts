import { describe, expect, it } from 'vitest';
import {
  cleanDemoRequest,
  clientIp,
  createRateLimiter,
  demoNoticeAddresses,
  demoRequestSchema,
  isHoneypotFilled,
  isPhoneWithCountryCode,
} from './demo-request';

describe('demoRequestSchema', () => {
  const base = { name: ' Asha ', email: 'Asha@Firm.IN', company: ' Northwind ', phone: '+91  98765 43210' };
  it('needs a name, a valid email, a company and a phone with its country code', () => {
    expect(demoRequestSchema.safeParse({ ...base, name: '' }).success).toBe(false);
    expect(demoRequestSchema.safeParse({ ...base, email: 'nope' }).success).toBe(false);
    expect(demoRequestSchema.safeParse({ ...base, phone: '' }).success).toBe(false);
    expect(demoRequestSchema.safeParse({ ...base, phone: '98765 43210' }).success).toBe(false);
    const ok = demoRequestSchema.safeParse(base);
    expect(ok.success).toBe(true);
    if (ok.success) {
      expect(cleanDemoRequest(ok.data)).toEqual({
        name: 'Asha',
        email: 'asha@firm.in',
        company: 'Northwind',
        phone: '+91 98765 43210',
        message: null,
      });
    }
  });

  it('takes an optional slot', () => {
    expect(demoRequestSchema.safeParse({ ...base, slot: '2026-12-21T05:30:00.000Z' }).success).toBe(true);
    expect(demoRequestSchema.safeParse({ ...base, slot: null }).success).toBe(true);
  });

  it('spots a filled honeypot', () => {
    const parsed = demoRequestSchema.parse({ ...base, website: 'http://spam' });
    expect(isHoneypotFilled(parsed)).toBe(true);
    expect(isHoneypotFilled(demoRequestSchema.parse(base))).toBe(false);
  });
});

describe('isPhoneWithCountryCode', () => {
  it('needs a + and 8 to 15 digits', () => {
    expect(isPhoneWithCountryCode('+91 98765 43210')).toBe(true);
    expect(isPhoneWithCountryCode('+1 (415) 555-0100')).toBe(true);
    expect(isPhoneWithCountryCode('98765 43210')).toBe(false);
    expect(isPhoneWithCountryCode('+91 123')).toBe(false);
  });
});

describe('demoNoticeAddresses', () => {
  it('splits on commas and semicolons, trims and drops repeats', () => {
    expect(demoNoticeAddresses(' info@vcfosuite.com, krishna@sbcllp.in;abdulfarhath@sbcllp.in ,INFO@vcfosuite.com,')).toEqual([
      'info@vcfosuite.com',
      'krishna@sbcllp.in',
      'abdulfarhath@sbcllp.in',
    ]);
    expect(demoNoticeAddresses(undefined)).toEqual([]);
  });
});

describe('createRateLimiter', () => {
  it('allows the limit per window, then refuses until the window ends', () => {
    const limiter = createRateLimiter({ limit: 2, windowMs: 1000 });
    expect(limiter.take('ip', 0)).toBe(true);
    expect(limiter.take('ip', 10)).toBe(true);
    expect(limiter.take('ip', 20)).toBe(false);
    expect(limiter.take('other', 20)).toBe(true);
    expect(limiter.take('ip', 1001)).toBe(true);
  });
});

describe('clientIp', () => {
  it('reads the last forwarded address, the one App Runner appended', () => {
    expect(clientIp(new Headers({ 'x-forwarded-for': '6.6.6.6, 1.2.3.4' }))).toBe('1.2.3.4');
    expect(clientIp(new Headers({ 'x-forwarded-for': '1.2.3.4' }))).toBe('1.2.3.4');
    expect(clientIp(new Headers())).toBe('unknown');
  });
});
