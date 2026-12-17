import { describe, expect, it } from 'vitest';
import {
  demoBookingConfig,
  demoSlots,
  freeDemoSlots,
  isDemoHoliday,
  isOfferedSlot,
  istClock,
  istDayKey,
  istSlotLabel,
  normaliseSlot,
  parseBookingHours,
} from './demo-slots';

const cfg = demoBookingConfig({});

describe('demoBookingConfig', () => {
  it('defaults to 11 AM to 1 PM and 3 to 6 PM IST, 10 working days, 2 hours notice', () => {
    expect(cfg).toEqual({
      windows: [
        { start: 660, end: 780 },
        { start: 900, end: 1080 },
      ],
      days: 10,
      leadMinutes: 120,
      holidays: [],
    });
  });

  it('reads the env and drops bad parts', () => {
    expect(parseBookingHours('10:00-12:00, bad, 14:30-14:00, 16:00-17:00')).toEqual([
      { start: 600, end: 720 },
      { start: 960, end: 1020 },
    ]);
    const c = demoBookingConfig({ DEMO_BOOKING_HOURS: 'nonsense', DEMO_BOOKING_DAYS: '5', DEMO_BOOKING_LEAD_MINUTES: '-3' });
    expect(c.windows).toEqual(cfg.windows);
    expect(c.days).toBe(5);
    expect(c.leadMinutes).toBe(120);
  });
});

describe('demoSlots', () => {
  // Friday 18 Dec 2026, 9:00 AM IST (03:30 UTC).
  const fridayMorning = new Date('2026-12-18T03:30:00Z');

  it('offers 30-minute slots in IST, Monday to Friday, over 10 working days', () => {
    const slots = demoSlots(fridayMorning, cfg);
    // 4 slots in the morning window and 6 in the afternoon, each day.
    expect(slots).toHaveLength(10 * 10);
    expect(slots[0]).toBe('2026-12-18T05:30:00.000Z'); // 11:00 AM IST
    expect(istClock(slots[0]!)).toBe('11:00 AM');
    expect(istClock(slots[3]!)).toBe('12:30 PM');
    expect(istClock(slots[4]!)).toBe('3:00 PM');
    expect(istClock(slots[9]!)).toBe('5:30 PM');
    const days = [...new Set(slots.map(istDayKey))];
    expect(days).toHaveLength(10);
    // Saturday 19 and Sunday 20 Dec are skipped, and so is Christmas (a national holiday).
    expect(days.slice(0, 3)).toEqual(['2026-12-18', '2026-12-21', '2026-12-22']);
    expect(days).not.toContain('2026-12-25');
    expect(days.at(-1)).toBe('2027-01-01');
  });

  it('keeps 2 hours notice, and counts today only while it has a slot left', () => {
    // Friday 18 Dec, 4:10 PM IST: only 6:00 PM would be past 6:10, so nothing is left today.
    const late = demoSlots(new Date('2026-12-18T10:40:00Z'), cfg);
    expect(istDayKey(late[0]!)).toBe('2026-12-21');
    expect([...new Set(late.map(istDayKey))]).toHaveLength(10);
    // Friday 18 Dec, 2:00 PM IST: 4:00 PM is the first slot.
    const midday = demoSlots(new Date('2026-12-18T08:30:00Z'), cfg);
    expect(istSlotLabel(midday[0]!)).toBe('Fri, 18 Dec 2026, 4:00 PM IST');
  });

  it('never offers a holiday, national or the firm\'s, and does not count it as a working day', () => {
    const withFirm = { ...cfg, holidays: ['2026-12-21', '2026-12-31'] };
    const days = [...new Set(demoSlots(fridayMorning, withFirm).map(istDayKey))];
    expect(days).toHaveLength(10);
    expect(days).not.toContain('2026-12-21');
    expect(days).not.toContain('2026-12-25');
    expect(days).not.toContain('2026-12-31');
    expect(days.slice(0, 2)).toEqual(['2026-12-18', '2026-12-22']);
    expect(days.at(-1)).toBe('2027-01-05');
  });

  it('knows the fixed national holidays in any year', () => {
    expect(isDemoHoliday('2027-01-26')).toBe(true);
    expect(isDemoHoliday('2027-08-15')).toBe(true);
    expect(isDemoHoliday('2027-10-02')).toBe(true);
    expect(isDemoHoliday('2026-12-25')).toBe(true);
    expect(isDemoHoliday('2026-12-24')).toBe(false);
    expect(isDemoHoliday('2026-12-24', ['2026-12-24'])).toBe(true);
  });

  it('treats a time just after IST midnight as the new IST day', () => {
    // 00:30 UTC on Sat 19 Dec is 6:00 AM IST Saturday, so the first slot is Monday 11:00 AM.
    expect(istSlotLabel(demoSlots(new Date('2026-12-19T00:30:00Z'), cfg)[0]!)).toBe('Mon, 21 Dec 2026, 11:00 AM IST');
    // 19:00 UTC on Sun 20 Dec is 00:30 AM IST Monday.
    expect(istDayKey(demoSlots(new Date('2026-12-20T19:00:00Z'), cfg)[0]!)).toBe('2026-12-21');
  });
});

describe('freeDemoSlots and isOfferedSlot', () => {
  const now = new Date('2026-12-18T03:30:00Z');

  it('hides booked slots, however the time is written', () => {
    const free = freeDemoSlots(now, ['2026-12-18T11:00:00+05:30', '2026-12-18T05:30:00Z', 'not a date'], cfg);
    expect(free).not.toContain('2026-12-18T05:30:00.000Z');
    expect(free).toHaveLength(99);
  });

  it('accepts only a slot that is on offer now', () => {
    expect(isOfferedSlot('2026-12-18T11:30:00+05:30', now, cfg)).toBe(true);
    expect(isOfferedSlot('2026-12-18T11:15:00+05:30', now, cfg)).toBe(false); // not on the half hour
    expect(isOfferedSlot('2026-12-19T11:00:00+05:30', now, cfg)).toBe(false); // Saturday
    expect(isOfferedSlot('2026-12-18T13:00:00+05:30', now, cfg)).toBe(false); // lunch break
    expect(isOfferedSlot('2026-12-17T11:00:00+05:30', now, cfg)).toBe(false); // past
    expect(isOfferedSlot('rubbish', now, cfg)).toBe(false);
    expect(isOfferedSlot('2026-12-25T11:00:00+05:30', now, cfg)).toBe(false); // Christmas
    expect(isOfferedSlot('2026-12-22T11:00:00+05:30', now, cfg)).toBe(true);
    expect(isOfferedSlot('2026-12-22T11:00:00+05:30', now, { ...cfg, holidays: ['2026-12-22'] })).toBe(false); // firm holiday
    expect(normaliseSlot('2026-12-18T11:30:00+05:30')).toBe('2026-12-18T06:00:00.000Z');
  });
});
