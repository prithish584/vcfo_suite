import 'server-only';

import type { AuthContext } from '@/auth/guards';
import { recordAuditEvent, recordAuditEventOnce } from '@/db/repositories/audit-events';
import { LIVE_SESSION_OPEN, type LiveSessionStatus } from './contract';

/**
 * LIVE BROWSER AUDIT (docs/specs/ask-vcfo/MEMORY-AND-AGENTS-PLAN.md, Phase 4 item 6; fix plan B1).
 *
 * A live browser session writes one `audit_events` row when it starts, pauses, resumes, reaches
 * the Submit gate (the point where a person must press Submit on the portal), is cancelled, and
 * ends as done, failed or expired. The rows are written in VCFO Suite through the audit
 * repository; the broker service never touches the database.
 *
 * Each event is written once:
 *   - start and the session's single terminal event (cancel or end) carry a dedupe key, so
 *     whichever writer gets there first (the stop route, the broker's callback, the reaper)
 *     writes it and the others find it already there;
 *   - pause, resume and submit-ready are written only on a real transition, and the session
 *     repository's compare-and-set means a retried or duplicated broker event sees no transition.
 *
 * The payload holds ids, the kind, the status, the end reason and who acted. Never a portal
 * login label, a value, a password, a captcha, an OTP, a cookie or the progress text
 * (SAFETY.md G1 to G3, G8).
 */

export type LiveAuditKind = 'start' | 'pause' | 'resume' | 'submit_ready' | 'cancel' | 'end';

/** Where the change came from: a person in Suite, the broker's signed callback, or the reaper job. */
export type LiveAuditSource = 'suite' | 'broker' | 'reaper';

/** The session fields the audit reads. A `live_browser_sessions` row and a `LiveSessionView` both fit. */
export interface LiveAuditSession {
  id: string;
  engagementId: string;
  taskId: string;
  runId: string | null;
  status: string;
  gate: string | null;
  endReason: string | null;
}

const isOpen = (status: string) => LIVE_SESSION_OPEN.has(status as LiveSessionStatus);

/** The audit events one change of a session means, in order. Pure, for the tests. */
export function liveSessionAuditKinds(before: Pick<LiveAuditSession, 'status' | 'gate'>, after: Pick<LiveAuditSession, 'status' | 'gate'>): LiveAuditKind[] {
  if (!isOpen(before.status)) return [];
  if (!isOpen(after.status)) return [after.status === 'cancelled' ? 'cancel' : 'end'];
  const kinds: LiveAuditKind[] = [];
  if (after.status === 'paused' && before.status !== 'paused') kinds.push('pause');
  if (before.status === 'paused' && after.status !== 'paused') kinds.push('resume');
  if (after.gate === 'SUBMIT' && before.gate !== 'SUBMIT') kinds.push('submit_ready');
  return kinds;
}

const SUMMARY: Record<LiveAuditKind, string> = {
  start: 'Started a live browser session',
  pause: 'Paused a live browser session',
  resume: 'Resumed a live browser session',
  submit_ready: 'Live browser session is ready for a person to press Submit',
  cancel: 'Cancelled a live browser session',
  end: 'Live browser session ended',
};

/** The one dedupe key for a kind that may exist once per session, or null for a repeatable kind. */
export function liveAuditDedupeKey(sessionId: string, kind: LiveAuditKind): string | null {
  if (kind === 'start') return `live_browser:${sessionId}:start`;
  if (kind === 'cancel' || kind === 'end') return `live_browser:${sessionId}:end`;
  return null;
}

/** The audit row for one event. Only ids, the kind, the status, the end reason and the source. */
export function liveAuditInput(session: LiveAuditSession, kind: LiveAuditKind, source: LiveAuditSource) {
  const terminal = kind === 'cancel' || kind === 'end';
  const summary = kind === 'end' ? `${SUMMARY.end} (${session.status})` : SUMMARY[kind];
  return {
    engagementId: session.engagementId,
    action: `live_browser.${kind}`,
    summary,
    metadata: {
      sessionId: session.id,
      taskId: session.taskId,
      runId: session.runId,
      kind,
      status: session.status,
      ...(terminal && session.endReason ? { endReason: session.endReason } : {}),
      source,
    },
    result: kind === 'end' && session.status === 'failed' ? ('failed' as const) : ('ok' as const),
  };
}

/** Writes one event. Never throws: an audit failure must not block the session it describes. */
export async function auditLiveSession(actor: AuthContext | null, session: LiveAuditSession, kind: LiveAuditKind, source: LiveAuditSource): Promise<void> {
  if (!actor) {
    console.warn('[live-browser] audit skipped, no actor', kind);
    return;
  }
  try {
    const input = liveAuditInput(session, kind, source);
    const key = liveAuditDedupeKey(session.id, kind);
    if (key) await recordAuditEventOnce(actor, input, key);
    else await recordAuditEvent(actor, input);
  } catch (error) {
    console.warn('[live-browser] audit threw', kind, error instanceof Error ? error.message : error);
  }
}

/** Writes every event one change means (`liveSessionAuditKinds`). */
export async function auditLiveSessionChange(
  actor: AuthContext | null,
  change: { before: LiveAuditSession; after: LiveAuditSession } | null,
  source: LiveAuditSource,
): Promise<void> {
  if (!change) return;
  for (const kind of liveSessionAuditKinds(change.before, change.after)) await auditLiveSession(actor, change.after, kind, source);
}
