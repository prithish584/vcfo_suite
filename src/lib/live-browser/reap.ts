import 'server-only';

import { demoEnabled, runInDemo, runInMain } from '@/db/demo-scope';
import { systemAgentSettings } from '@/db/repositories/agent-settings';
import { systemEndSession, systemListOpenSessions, systemSessionAuditActor, type LiveSessionRow } from '@/db/repositories/live-browser-sessions';
import { browserConfigured } from '@/lib/card-agents/config';
import type { AgentSettings } from '@/lib/card-agents/settings';
import { auditLiveSessionChange } from './audit';
import { brokerPost } from './broker-client';
import type { LiveSessionEndReason } from './contract';

/**
 * Ending live sessions without a person (the reaper and the kill switch). One copy, used by the
 * Inngest reaper (local), the cron route `/api/cron/live-browser` (production, where Inngest crons
 * never run) and Settings > Agents when the kill switch is turned on (LB-01).
 */

/** Extra minutes past a limit before the reaper steps in (the broker ends sessions itself first). */
const GRACE_MINUTES = 2;
/** A session still `starting` after this long never opened. */
const START_MINUTES = 5;

/** Why an open session must end now, or null. Pure, for the tests. */
export function reapReason(row: Pick<LiveSessionRow, 'status' | 'createdAt' | 'lastActivityAt'>, settings: Pick<AgentSettings, 'killSwitch' | 'idleMinutes' | 'maxMinutes'>, configured: boolean, now: Date): LiveSessionEndReason | null {
  const minutes = (d: Date) => (now.getTime() - d.getTime()) / 60_000;
  if (!configured) return 'error';
  if (settings.killSwitch) return 'kill_switch';
  if (minutes(row.createdAt) > settings.maxMinutes + GRACE_MINUTES) return 'max_time';
  if (minutes(row.lastActivityAt) > settings.idleMinutes + GRACE_MINUTES) return 'idle';
  if (row.status === 'starting' && minutes(row.createdAt) > START_MINUTES) return 'error';
  return null;
}

const NOTE: Record<LiveSessionEndReason, string> = {
  done: 'Done.',
  cancelled: 'Stopped.',
  idle: 'Stopped after no activity.',
  max_time: 'Stopped at the time limit.',
  kill_switch: 'Stopped by the kill switch.',
  error: 'The live browser lost this session.',
};

/**
 * End one open session: ask the broker to stop it (it cancels the run, closes the browser and
 * deletes the profile), then mark the row ended whether or not the broker answered, and audit the
 * end once as the person who started the session (B1).
 */
async function endOpenSession(row: Pick<LiveSessionRow, 'id'>, reason: LiveSessionEndReason, configured: boolean): Promise<void> {
  if (configured) {
    await brokerPost(`/sessions/${row.id}/stop`, { sessionId: row.id, reason }).catch((error: Error) => console.error('[live-browser] stop not delivered', row.id, error.message));
  }
  const change = await systemEndSession(row.id, reason, NOTE[reason]);
  if (change) await auditLiveSessionChange(await systemSessionAuditActor(change.after), change, 'reaper');
}

/** Ends every open session in the current database now. Returns how many were open. */
export async function stopAllLiveSessions(reason: LiveSessionEndReason): Promise<number> {
  const configured = browserConfigured();
  const open = await systemListOpenSessions();
  for (const row of open) await endOpenSession(row, reason, configured);
  return open.length;
}

export type SweepResult = { checked: number; ended: number };

/** One reaper pass over the current database: ends the sessions that `reapReason` or the broker says must end. */
export async function sweepLiveSessions(now: Date): Promise<SweepResult> {
  const settings = await systemAgentSettings();
  const configured = browserConfigured();
  const open = await systemListOpenSessions();
  let ended = 0;
  for (const row of open) {
    let reason = reapReason(row, settings, configured, now);
    if (!reason && configured) {
      // The broker restarted or lost the session: the table must not say it is still open.
      const status = await brokerPost(`/sessions/${row.id}/status`, { sessionId: row.id }).catch(() => null);
      if (status?.status === 404) reason = 'error';
    }
    if (!reason) continue;
    await endOpenSession(row, reason, configured);
    ended += 1;
  }
  return { checked: open.length, ended };
}

/** The reaper on the main database and, when demo logins are on, on the demo database. */
export async function sweepAllDatabases(now: Date): Promise<{ main: SweepResult; demo: SweepResult }> {
  const main = await runInMain(() => sweepLiveSessions(now));
  const demo = demoEnabled()
    ? await runInDemo(() => sweepLiveSessions(now)).catch((error: Error) => {
        console.error('[live-browser] demo sweep failed', error.message);
        return { checked: 0, ended: 0 };
      })
    : { checked: 0, ended: 0 };
  return { main, demo };
}
