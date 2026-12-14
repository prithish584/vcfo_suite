import { inngest } from '@/jobs/client';
import { PAUSED, skipWhenPaused, withRunNow } from '@/jobs/dev-controls';
import { notificationRetentionCutoff, systemDeleteNotificationsOlderThan } from '@/db/repositories/notifications';

/**
 * Scheduled, daily at 03:30 India time: keep one year of notification history (owner answer
 * Q13, 12 Dec 2026). Bell rows created more than 365 days ago are deleted in batches of 1,000
 * through `systemDeleteNotificationsOlderThan`. Nothing else is deleted: not audit events, not
 * delivery records, not email history. A run that hits its batch cap says `more: true`, and the
 * next day's run carries on. Running it twice deletes nothing the second time.
 *
 * Registered in app/api/inngest/route.ts and src/lib/dev/jobs-registry.ts.
 */
export const NOTIFICATION_RETENTION_CRON = 'TZ=Asia/Kolkata 30 3 * * *';

export async function runNotificationRetention(now: Date = new Date()) {
  const cutoff = notificationRetentionCutoff(now);
  const result = await systemDeleteNotificationsOlderThan(cutoff);
  return { cutoff: cutoff.toISOString(), ...result };
}

export const notificationRetention = inngest.createFunction(
  { id: 'notification-retention', retries: 2 },
  withRunNow('notification-retention', NOTIFICATION_RETENTION_CRON),
  async ({ step }) => {
    if (await skipWhenPaused(step)) return PAUSED;
    return step.run('delete-old-notifications', () => runNotificationRetention(new Date()));
  },
);
