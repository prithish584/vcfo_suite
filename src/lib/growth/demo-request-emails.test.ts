import { describe, expect, it } from 'vitest';
import { demoConfirmationEmail, demoIcs, demoNoticeEmail, demoRequestRows } from './demo-request-emails';

const row = { name: 'Asha <Rao>', email: 'asha@firm.in', company: 'Northwind & Co', phone: '+91 98765 43210', message: '<b>hi</b>' };
const SLOT = '2026-12-21T06:00:00.000Z'; // Mon 21 Dec 2026, 11:30 AM IST
const BASE = 'https://vcfosuite.com';
const LINK = 'https://vcfosuite.com/demo/time?t=abc.def';

describe('demoNoticeEmail (to the firm)', () => {
  it('lists the answers, escaped, with the slot and a link to Growth', () => {
    const mail = demoNoticeEmail(row, { baseUrl: BASE, slotStart: SLOT });
    expect(mail.subject).toBe('New demo request: Northwind & Co');
    expect(mail.html).toContain('&lt;b&gt;hi&lt;/b&gt;');
    expect(mail.html).toContain('Northwind &amp; Co');
    expect(mail.html).not.toContain('<b>hi</b>');
    expect(mail.html).toContain(`${BASE}/app/super/growth`);
    expect(mail.text).toContain('Mon, 21 Dec 2026, 11:30 AM IST');
    expect(mail.text).toContain('The calendar invite is attached.');
  });

  it('says when no time was picked, and when the time moved', () => {
    expect(demoRequestRows(row, null).find((r) => r.label === 'Demo time')?.value).toBe('Not picked yet');
    expect(demoNoticeEmail(row, { baseUrl: BASE, slotStart: SLOT, moved: true }).subject).toBe('Demo time changed: Northwind & Co');
  });
});

describe('demoConfirmationEmail (thank-you to the person who asked)', () => {
  it('thanks them and shows a picked time as their preferred time, to be confirmed', () => {
    const mail = demoConfirmationEmail(row, { slotStart: SLOT, baseUrl: BASE });
    expect(mail.subject).toBe('Welcome to VCFO Suite: thank you for requesting a demo');
    expect(mail.html).toContain('Thank you for requesting a demo');
    expect(mail.html).toContain('Welcome to VCFO Suite, and thank you for requesting a demo.');
    expect(mail.html).toContain('Your preferred time');
    expect(mail.html).toContain('Mon, 21 Dec 2026, 11:30 AM IST');
    expect(mail.html).toContain('To be confirmed by our team');
    expect(mail.html).toContain('Hi Asha,');
    expect(mail.text).toContain('Your preferred time: Mon, 21 Dec 2026, 11:30 AM IST (to be confirmed)');
    expect(mail.text).toContain('Team VCFO Suite');
  });

  it('never says booked and carries no calendar or change-time link', () => {
    for (const slotStart of [SLOT, null]) {
      const { html, text } = demoConfirmationEmail(row, { slotStart, baseUrl: BASE });
      for (const body of [html, text]) {
        expect(body).not.toMatch(/booked/i);
        expect(body).not.toContain('Change time');
        expect(body).not.toContain('Pick a time');
        expect(body).not.toContain('calendar.google.com');
        expect(body).not.toContain('/demo/time');
      }
    }
  });

  it('without a time, says the team will be in touch to fix one', () => {
    const mail = demoConfirmationEmail(row, { baseUrl: BASE });
    expect(mail.html).not.toContain('Your preferred time');
    expect(mail.text).toContain('email you to fix a time');
  });

  it('shows both logos by absolute URL, in the MIS report look', () => {
    const { html } = demoConfirmationEmail(row, { slotStart: SLOT, baseUrl: BASE });
    expect(html).toContain(`${BASE}/sbc-logo-light.png`);
    expect(html).toContain(`${BASE}/client-portal/vcfo-logo-on-white.png`);
    expect(html).toContain('#14305E');
    expect(html).toContain('#EC6A1F');
    expect(html).toContain('Prepared with VCFO Suite by SBC');
    expect(html).not.toMatch(/src="\//);
  });
});

describe('demoIcs', () => {
  it('is a 30-minute invite for the slot, and can cancel it', () => {
    const now = new Date('2026-12-17T10:00:00Z');
    const ics = demoIcs('req-1', row, SLOT, { now, bookingUrl: LINK });
    expect(ics.filename).toBe('vcfo-suite-demo.ics');
    expect(ics.contentType).toBe('text/calendar; charset=utf-8');
    const text = new TextDecoder().decode(ics.content);
    expect(text).toContain('METHOD:PUBLISH');
    expect(text).toContain('UID:demo-req-1@vcfosuite.com');
    expect(text).toContain('DTSTART:20261221T060000Z');
    expect(text).toContain('DTEND:20261221T063000Z');
    const cancel = new TextDecoder().decode(demoIcs('req-1', row, SLOT, { now, cancel: true }).content);
    expect(cancel).toContain('METHOD:CANCEL');
    expect(cancel).toContain('UID:demo-req-1@vcfosuite.com');
  });
});
