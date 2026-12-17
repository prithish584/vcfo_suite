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

describe('demoConfirmationEmail (to the person who asked)', () => {
  it('says the demo is booked, with Change time and Add to calendar', () => {
    const mail = demoConfirmationEmail(row, { slotStart: SLOT, bookingUrl: LINK, requestId: 'req-1', baseUrl: BASE });
    expect(mail.subject).toBe('Your VCFO Suite demo is booked: Mon, 21 Dec 2026, 11:30 AM IST');
    expect(mail.html).toContain('Your demo is booked');
    expect(mail.html).toContain('Change time');
    expect(mail.html).toContain('Add to calendar');
    expect(mail.html).toContain(LINK.replace('?', '?').replace(/&/g, '&amp;'));
    expect(mail.html).toContain('https://calendar.google.com/');
    expect(mail.html).toContain('Hi Asha,');
    expect(mail.text).toContain(`Change time: ${LINK}`);
    expect(mail.text).toContain('Team VCFO Suite');
  });

  it('shows both logos by absolute URL, in the MIS report look', () => {
    const { html } = demoConfirmationEmail(row, { slotStart: SLOT, bookingUrl: LINK, requestId: 'req-1', baseUrl: BASE });
    expect(html).toContain(`${BASE}/sbc-logo-light.png`);
    expect(html).toContain(`${BASE}/client-portal/vcfo-logo-on-white.png`);
    expect(html).toContain('#14305E');
    expect(html).toContain('#EC6A1F');
    expect(html).toContain('Prepared with VCFO Suite by SBC');
    expect(html).not.toMatch(/src="\//);
  });

  it('asks to pick a time when none was picked, and after a cancel', () => {
    const pending = demoConfirmationEmail(row, { bookingUrl: LINK, baseUrl: BASE });
    expect(pending.subject).toBe('Your VCFO Suite demo request is in');
    expect(pending.html).toContain('Pick a time');
    expect(pending.html).not.toContain('Change time');
    const cancelled = demoConfirmationEmail(row, { kind: 'cancelled', bookingUrl: LINK, baseUrl: BASE });
    expect(cancelled.subject).toBe('Your VCFO Suite demo time is cancelled');
    expect(cancelled.text).toContain(`Pick a time: ${LINK}`);
    const moved = demoConfirmationEmail(row, { kind: 'moved', slotStart: SLOT, bookingUrl: LINK, baseUrl: BASE });
    expect(moved.subject).toBe('Your VCFO Suite demo is moved to Mon, 21 Dec 2026, 11:30 AM IST');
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
