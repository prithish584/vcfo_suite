import { inngest } from './client';
import { PAUSED, skipWhenPaused, withRunNow } from '@/jobs/dev-controls';
import { demoEnabled, runInDemo, runInMain } from '@/db/demo-scope';
import { sweepLiveSessions } from '@/lib/live-browser/reap';

export { reapReason } from '@/lib/live-browser/reap';

/**
 * LIVE BROWSER REAPER, every five minutes: ends open live sessions that are idle, over their hard
 * stop, stopped by the kill switch, or that the broker no longer holds, so `live_browser_sessions`
 * never says a browser is open when it is not (proposed G19). The broker applies the same limits
 * itself; this is the second net. Runs on the main database and, when demo logins are on, on the
 * demo database. Returns early while "Pause all jobs" is on. Registered in app/api/inngest/route.ts.
 *
 * Inngest crons do not run in production. There an EventBridge rule calls
 * `POST /api/cron/live-browser`, which runs the same sweep (`src/lib/live-browser/reap.ts`).
 */
export const liveBrowserReaper = inngest.createFunction(
  { id: 'live-browser-reaper' },
  withRunNow('live-browser-reaper', '*/5 * * * *'),
  async ({ step }) => {
    if (await skipWhenPaused(step)) return PAUSED;
    const main = await step.run('main', () => runInMain(() => sweepLiveSessions(new Date())));
    const demo = demoEnabled()
      ? await step.run('demo', () =>
          runInDemo(() => sweepLiveSessions(new Date())).catch((error: Error) => {
            console.error('[live-browser] demo sweep failed', error.message);
            return { checked: 0, ended: 0 };
          }),
        )
      : { checked: 0, ended: 0 };
    return { main, demo };
  },
);
