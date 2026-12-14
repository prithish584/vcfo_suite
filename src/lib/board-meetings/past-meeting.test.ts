import { describe, expect, it } from 'vitest';
import { directorEmailBlocked, minutesEmailBlocked, pastResolutionLabels, presentQuorum, recordedAfterEvent } from './past-meeting';

describe('past meeting rule', () => {
  const today = '2026-12-14';

  it('blocks director emails for a meeting dated before today', () => {
    expect(directorEmailBlocked({ meetingDate: '2026-12-13', status: 'sent', sentAt: new Date() }, today)).toBe(true);
    expect(directorEmailBlocked({ meetingDate: '2026-11-01', status: 'approved', sentAt: null }, today)).toBe(true);
  });

  it('allows director emails for a meeting today or later that went through VCFO Suite', () => {
    expect(directorEmailBlocked({ meetingDate: '2026-12-14', status: 'approved', sentAt: null }, today)).toBe(false);
    expect(directorEmailBlocked({ meetingDate: '2026-12-30', status: 'sent', sentAt: '2026-12-10T05:00:00Z' }, today)).toBe(false);
  });

  it('blocks a meeting recorded after the event, whatever its date', () => {
    expect(recordedAfterEvent({ status: 'held', sentAt: null })).toBe(true);
    expect(recordedAfterEvent({ status: 'held', sentAt: '2026-12-01T05:00:00Z' })).toBe(false);
    expect(directorEmailBlocked({ meetingDate: '2026-12-14', status: 'held', sentAt: null }, today)).toBe(true);
  });

  it('names the ticked decisions in form order', () => {
    expect(pastResolutionLabels(['share-allotment', 'auditor', 'junk'])).toEqual(['First auditor appointed', 'Shares allotted to the subscribers']);
  });

  it('checks the Sec 174 quorum on the directors ticked present', () => {
    expect(presentQuorum(1, 2)).toEqual({ ok: false, needed: 2 });
    expect(presentQuorum(2, 3)).toEqual({ ok: true, needed: 2 });
    expect(presentQuorum(0, 0).ok).toBe(true);
  });
});

describe('minutes emails', () => {
  it('may go only when the notice went out from VCFO', () => {
    expect(minutesEmailBlocked({ sentAt: '2026-11-20T10:00:00Z' })).toBe(false);
    expect(minutesEmailBlocked({ sentAt: null })).toBe(true);
  });
});
