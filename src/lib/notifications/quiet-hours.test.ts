import { describe, expect, it } from 'vitest';

import {
  MORNING_DIGEST_CRON,
  daysUntilIst,
  holdSummary,
  inFirmQuietHours,
  isHoldableEmailPurpose,
  isUrgentNotice,
  istDay,
  quietHoursEnabled,
  shouldHoldForQuietHours,
} from '@/lib/notifications/quiet-hours';

/** India is UTC+05:30, so 20:00 IST is 14:30 UTC and 08:00 IST is 02:30 UTC. */
const ist = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00+05:30`);
const ON = { NOTIFICATION_QUIET_HOURS: 'on' };

describe('firm quiet hours (Q10)', () => {
  it.each([
    ['19:59', false],
    ['20:00', true],
    ['23:30', true],
    ['00:00', true],
    ['07:59', true],
    ['08:00', false],
    ['12:00', false],
  ])('%s India time in quiet hours: %s', (hhmm, expected) => {
    expect(inFirmQuietHours(ist('2026-12-12', hhmm))).toBe(expected);
  });

  it('the switch turns holding off', () => {
    expect(quietHoursEnabled({})).toBe(true);
    expect(quietHoursEnabled({ NOTIFICATION_QUIET_HOURS: 'on' })).toBe(true);
    for (const v of ['off', 'OFF', 'false', '0', ' off ']) expect(quietHoursEnabled({ NOTIFICATION_QUIET_HOURS: v })).toBe(false);
  });

  it('the digest runs at 9 AM India time', () => {
    expect(MORNING_DIGEST_CRON).toBe('TZ=Asia/Kolkata 0 9 * * *');
  });
});

describe('India dates', () => {
  it('istDay uses the India date, not the UTC date', () => {
    // 21:00 UTC on the 11th is 02:30 on the 12th in India.
    expect(istDay(new Date('2026-12-11T21:00:00Z'))).toBe('2026-12-12');
    expect(istDay(ist('2026-12-12', '23:59'))).toBe('2026-12-12');
  });

  it('daysUntilIst counts whole India days', () => {
    const now = ist('2026-12-12', '22:00');
    expect(daysUntilIst('2026-12-12', now)).toBe(0);
    expect(daysUntilIst('2026-12-13', now)).toBe(1);
    expect(daysUntilIst('2026-12-10', now)).toBe(-2);
    expect(daysUntilIst('2026-12-12T00:00:00.000Z', now)).toBe(0);
    expect(daysUntilIst('', now)).toBeNull();
    expect(daysUntilIst(null, now)).toBeNull();
    expect(daysUntilIst('not a date', now)).toBeNull();
  });
});

describe('urgent notices', () => {
  const now = ist('2026-12-12', '21:00');

  it('only an item due today is urgent', () => {
    expect(isUrgentNotice({ dueDate: '2026-12-12' }, now)).toBe(true);
    expect(isUrgentNotice({ daysToDue: 0 }, now)).toBe(true);
    expect(isUrgentNotice({ dueDate: '2026-12-13' }, now)).toBe(false);
    expect(isUrgentNotice({ dueDate: '2026-12-11' }, now)).toBe(false); // overdue: the morning is soon enough
    expect(isUrgentNotice({ daysToDue: -1 }, now)).toBe(false);
    expect(isUrgentNotice({}, now)).toBe(false);
  });

  it('days to due wins over a due date when both are given', () => {
    expect(isUrgentNotice({ daysToDue: 0, dueDate: '2026-12-20' }, now)).toBe(true);
  });
});

describe('shouldHoldForQuietHours', () => {
  it('holds a non-urgent notice at night', () => {
    expect(shouldHoldForQuietHours({ now: ist('2026-12-12', '21:00') }, ON)).toBe(true);
    expect(shouldHoldForQuietHours({ now: ist('2026-12-13', '07:00'), dueDate: '2026-12-20' }, ON)).toBe(true);
  });

  it('sends an item due today at night', () => {
    expect(shouldHoldForQuietHours({ now: ist('2026-12-12', '21:00'), dueDate: '2026-12-12' }, ON)).toBe(false);
    expect(shouldHoldForQuietHours({ now: ist('2026-12-13', '06:00'), daysToDue: 0 }, ON)).toBe(false);
  });

  it('sends everything in the day', () => {
    expect(shouldHoldForQuietHours({ now: ist('2026-12-12', '10:00') }, ON)).toBe(false);
  });

  it('holds nothing when the switch is off', () => {
    expect(shouldHoldForQuietHours({ now: ist('2026-12-12', '21:00') }, { NOTIFICATION_QUIET_HOURS: 'off' })).toBe(false);
  });
});

describe('isHoldableEmailPurpose', () => {
  it.each([
    'progress.step_completed.lead',
    'progress.review_rejected.manager',
    'alert.approval',
    'alert.escalation',
    'approval.reminder',
    'escalation.manager',
    'board_meeting.reminder.d1',
    'request-list.reminder',
    'compliance.reminder',
    'tasks.assigned',
    'step_opened.client',
    'expiry.alert',
  ])('%s is held at night', (purpose) => {
    expect(isHoldableEmailPurpose(purpose)).toBe(true);
  });

  it.each(['auth.otp', 'invite', 'welcome', 'digest.morning', 'digest.daily', 'compose.send', 'receivables.reminder', '', null, undefined])(
    '%s is never held',
    (purpose) => {
      expect(isHoldableEmailPurpose(purpose as string | null | undefined)).toBe(false);
    },
  );
});

describe('holdSummary', () => {
  it('squashes white space and keeps 240 characters', () => {
    expect(holdSummary('  a\n\n b  ')).toBe('a b');
    expect(holdSummary('x'.repeat(300))).toHaveLength(240);
    expect(holdSummary(null)).toBe('');
  });
});
