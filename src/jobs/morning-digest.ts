import { inngest } from '@/jobs/client';
import { PAUSED, skipWhenPaused, withRunNow } from '@/jobs/dev-controls';
import {
  systemClaimHoldsForDigest,
  systemPendingHoldAddresses,
  systemReleaseHolds,
  systemUnclaimHolds,
} from '@/db/repositories/notification-holds';
import { buildMorningDigestEmail } from '@/lib/digest/morning-digest-email';
import { sendEmail } from '@/lib/email/send-email';
import { MORNING_DIGEST_CRON, istDay } from '@/lib/notifications/quiet-hours';

/**
 * Scheduled, daily at 09:00 India time: the morning digest (owner answer Q10).
 *
 * Every address with notices that quiet hours held (8 PM to 8 AM) gets one email that lists
 * them; the holds are then released. The digest itself is never held (its purpose,
 * `digest.morning`, is not a holdable one), and it still passes the demo and client-messages
 * gates in `sendEmail`.
 *
 * Idempotent: only unreleased holds are claimed, each address runs in its own step (a retried
 * run does not send a finished step again), and a second run the same morning finds nothing.
 * A failed send un-claims its holds, so the next digest carries them.
 *
 * Registered in app/api/inngest/route.ts and src/lib/dev/jobs-registry.ts.
 */

export type MorningDigestOutcome = 'sent' | 'skipped' | 'failed' | 'empty';

/** One address's digest: claim, send, then release (or give back on failure). */
export async function sendMorningDigestTo(address: string, now: Date): Promise<MorningDigestOutcome> {
  const day = istDay(now);
  const held = await systemClaimHoldsForDigest(address, day, now);
  if (held.length === 0) return 'empty';
  const copy = buildMorningDigestEmail(held);
  if (!copy) return 'empty';
  const res = await sendEmail({ to: address, subject: copy.subject, html: copy.html, text: copy.text, purpose: 'digest.morning' });
  const ids = held.map((h) => h.id);
  if (res.ok || res.skipped) {
    // A skip (email not set up here, a demo mailbox, client messages off) is final, as for the
    // daily digest: the notices are still in the bell, and holding them forever helps no one.
    await systemReleaseHolds(ids, now);
    return res.ok ? 'sent' : 'skipped';
  }
  await systemUnclaimHolds(ids);
  return 'failed';
}

export const morningDigest = inngest.createFunction(
  { id: 'morning-digest', retries: 2 },
  withRunNow('morning-digest', MORNING_DIGEST_CRON),
  async ({ step }) => {
    if (await skipWhenPaused(step)) return PAUSED;
    const plan = await step.run('load-addresses', async () => {
      const startedAt = new Date().toISOString();
      return { startedAt, addresses: await systemPendingHoldAddresses(new Date(startedAt)) };
    });
    const counts: Record<MorningDigestOutcome, number> = { sent: 0, skipped: 0, failed: 0, empty: 0 };
    for (const address of plan.addresses) {
      const outcome = (await step.run(`digest-${address}`, () =>
        sendMorningDigestTo(address, new Date(plan.startedAt)),
      )) as MorningDigestOutcome;
      counts[outcome] += 1;
    }
    return { addresses: plan.addresses.length, ...counts };
  },
);
