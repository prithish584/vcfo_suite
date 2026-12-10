import 'server-only';

import type { AuthContext } from '@/auth/guards';
import { recordAuditEventOnceOrThrow, recordAuditEventOrThrow } from '@/db/repositories/audit-events';
import { systemSessionAuditActor } from '@/db/repositories/live-browser-sessions';
import { LIVE_SESSION_OPEN, type LiveSessionStatus, type SessionEvent } from './contract';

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
 * LB-13: each viewer who opens the stream (`viewer_join`) and each control a person uses
 * (`control`: pause, resume, Fill page, Fill again, Skip) is written too, as that person, with
 * their user id. The broker's own "Fill page" for a page that matched the "Fill now" approval is
 * written as the starter's control, marked `auto`.
 *
 * The payload holds ids, the kind, the status, the end reason and who acted. Never a portal
 * login label, a value, a password, a captcha, an OTP, a cookie, an IP address or the progress
 * text (SAFETY.md G1 to G3, G8).
 *
 * A write never blocks the session. A failed write is not silent either: it is logged as an error
 * that starts with `LIVE_AUDIT_FAILED`, so a CloudWatch metric filter on that text can raise an
 * alarm (LB-13).
 */

/** The fixed start of the error line for a failed live browser audit write (LB-13). */
export const LIVE_AUDIT_FAILED = '[live-browser] LIVE_AUDIT_FAILED';

/** Logs one failed audit write as one JSON line. Ids and the reason only. */
function auditFailed(details: Record<string, unknown>): void {
  console.error(`${LIVE_AUDIT_FAILED} ${JSON.stringify(details)}`);
}

const reasonOf = (error: unknown): string => (error instanceof Error ? error.message : String(error)).slice(0, 300);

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
    auditFailed({ kind, sessionId: session.id, reason: 'no_actor' });
    return;
  }
  try {
    const input = liveAuditInput(session, kind, source);
    const key = liveAuditDedupeKey(session.id, kind);
    if (key) await recordAuditEventOnceOrThrow(actor, input, key);
    else await recordAuditEventOrThrow(actor, input);
  } catch (error) {
    auditFailed({ kind, sessionId: session.id, reason: reasonOf(error) });
  }
}

const VIEWER_SUMMARY = {
  viewer_join: 'Opened the live browser stream',
  control: 'Used a live browser control',
} as const;

/** The audit row for a viewer join or a control (LB-13). Ids, the role or the control, and the user id. */
export function liveViewerAuditInput(session: LiveAuditSession, event: Pick<SessionEvent, 'viewer' | 'control'>) {
  const base = { sessionId: session.id, taskId: session.taskId, runId: session.runId, source: 'broker' as const };
  if (event.control) {
    const { action, userId, auto } = event.control;
    return {
      engagementId: session.engagementId,
      action: 'live_browser.control',
      summary: `${VIEWER_SUMMARY.control}: ${action.replace('_', ' ')}${auto ? ' (approved with Fill now)' : ''}`,
      metadata: { ...base, kind: 'control', control: action, userId, auto: Boolean(auto) },
      result: 'ok' as const,
    };
  }
  const viewer = event.viewer!;
  return {
    engagementId: session.engagementId,
    action: 'live_browser.viewer_join',
    summary: `${VIEWER_SUMMARY.viewer_join} (${viewer.role})`,
    metadata: { ...base, kind: 'viewer_join', userId: viewer.userId, role: viewer.role },
    result: 'ok' as const,
  };
}

/**
 * LB-13: writes the viewer join and the control in one broker event, each as the person named in
 * it (their user id came from the viewer token Suite signed). Never throws.
 */
export async function auditLiveViewerEvent(session: LiveAuditSession, event: SessionEvent): Promise<void> {
  const parts: Array<Pick<SessionEvent, 'viewer' | 'control'>> = [];
  if (event.viewer?.userId) parts.push({ viewer: event.viewer });
  if (event.control?.userId) parts.push({ control: event.control });
  for (const part of parts) {
    const input = liveViewerAuditInput(session, part);
    try {
      const actor = await systemSessionAuditActor({ startedBy: String(input.metadata.userId) });
      if (!actor) {
        auditFailed({ kind: input.metadata.kind, sessionId: session.id, userId: input.metadata.userId, reason: 'no_actor' });
        continue;
      }
      await recordAuditEventOrThrow(actor, input);
    } catch (error) {
      auditFailed({ kind: input.metadata.kind, sessionId: session.id, reason: reasonOf(error) });
    }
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
