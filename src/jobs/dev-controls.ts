import { runNowEvent } from '@/lib/dev/parse';
import { systemJobsPaused } from '@/db/repositories/dev-settings';

/**
 * Developer console controls shared by the jobs.
 *
 * `withRunNow` gives a cron job a second trigger, `dev/run.<id>`, so "Run now" on the Jobs page
 * can start it once (POST /api/dev/jobs/run). `skipWhenPaused` reads "Pause all jobs" inside
 * a step, so a retry sees the same answer; a job that sends reminders, digests, alerts or
 * mail returns `{ skipped: 'paused' }` when it is on.
 */

export function withRunNow(id: string, cron: string): [{ cron: string }, { event: string }] | [{ event: string }] {
  return cronAllowed(id) ? [{ cron }, { event: runNowEvent(id) }] : [{ event: runNowEvent(id) }];
}

/**
 * Whether a scheduled job keeps its schedule. Production never ran these (no Inngest keys until
 * Dec 2026), so adding the keys must not wake about 30 reminder, digest and email jobs at once. In
 * production a job is scheduled only when its id is in `INNGEST_CRON_ALLOW` (comma-separated, or
 * `*` for all); every job keeps its "Run now" trigger. Elsewhere all are scheduled unless the
 * variable is set.
 */
export function cronAllowed(id: string, env: Record<string, string | undefined> = process.env): boolean {
  const raw = env.INNGEST_CRON_ALLOW?.trim();
  if (raw === undefined || raw === '') return env.NODE_ENV !== 'production';
  const allowed = raw.split(',').map((s) => s.trim()).filter(Boolean);
  return allowed.includes('*') || allowed.includes(id);
}

type StepLike = { run: <T>(name: string, fn: () => Promise<T>) => Promise<unknown> };

export const PAUSED = { skipped: 'paused' } as const;

/** True when "Pause all jobs" is on. Read in its own step. */
export async function skipWhenPaused(step: StepLike): Promise<boolean> {
  return (await step.run('check-paused', () => systemJobsPaused())) === true;
}
