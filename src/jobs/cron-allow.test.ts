import { describe, expect, it, vi } from 'vitest';

vi.mock('@/db/repositories/dev-settings', () => ({ systemJobsPaused: async () => false }));

const { cronAllowed, withRunNow } = await import('./dev-controls');

describe('scheduled jobs allow-list', () => {
  it('schedules nothing in production until a job is listed', () => {
    expect(cronAllowed('daily-digest', { NODE_ENV: 'production' })).toBe(false);
    expect(cronAllowed('daily-digest', { NODE_ENV: 'production', INNGEST_CRON_ALLOW: 'live-browser-reaper, daily-digest' })).toBe(true);
    expect(cronAllowed('weekly-digest', { NODE_ENV: 'production', INNGEST_CRON_ALLOW: 'daily-digest' })).toBe(false);
    expect(cronAllowed('weekly-digest', { NODE_ENV: 'production', INNGEST_CRON_ALLOW: '*' })).toBe(true);
  });

  it('keeps every schedule in development unless the list is set', () => {
    expect(cronAllowed('daily-digest', { NODE_ENV: 'development' })).toBe(true);
    expect(cronAllowed('daily-digest', { NODE_ENV: 'development', INNGEST_CRON_ALLOW: 'other' })).toBe(false);
  });

  it('always keeps the Run now trigger', () => {
    const triggers = withRunNow('daily-digest', '0 9 * * *');
    expect(triggers[triggers.length - 1]).toEqual({ event: expect.stringContaining('daily-digest') });
  });
});
