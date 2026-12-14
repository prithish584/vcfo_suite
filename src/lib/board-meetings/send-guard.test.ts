import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
vi.mock('@/lib/email/send-email', () => ({ sendEmail: vi.fn() }));
vi.mock('@/storage/s3', () => ({ getObjectBuffer: vi.fn(), bucketKey: vi.fn() }));
vi.mock('@/db/repositories/outlook-connections', () => ({ systemTeamsMeeting: vi.fn() }));
vi.mock('@/db/repositories/notifications', () => ({ createNotificationsForUsers: vi.fn() }));

const { assertDirectorEmailAllowed } = await import('./send');

// Owner's rule (14 Dec 2026): no email goes to any director about a meeting in the past.
describe('assertDirectorEmailAllowed', () => {
  it('blocks a meeting dated before today', () => {
    expect(() => assertDirectorEmailAllowed({ meetingDate: '2026-12-01', status: 'approved', sentAt: null }, '2026-12-14')).toThrow(
      expect.objectContaining({ status: 409, code: 'past_meeting_no_director_email' }),
    );
  });

  it('blocks a meeting recorded after the event, even when dated today', () => {
    expect(() => assertDirectorEmailAllowed({ meetingDate: '2026-12-14', status: 'held', sentAt: null }, '2026-12-14')).toThrow();
  });

  it('allows a meeting dated today or later', () => {
    expect(() => assertDirectorEmailAllowed({ meetingDate: '2026-12-14', status: 'approved', sentAt: null }, '2026-12-14')).not.toThrow();
    expect(() => assertDirectorEmailAllowed({ meetingDate: '2026-12-30', status: 'sent', sentAt: new Date() }, '2026-12-14')).not.toThrow();
  });
});
