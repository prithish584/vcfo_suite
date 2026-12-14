import { quorumNeeded } from './rules';

/**
 * PAST MEETINGS — the owner's rule of 14 Dec 2026 and the "Record past meeting" form.
 *
 * The rule: no email goes to any director about a meeting dated before today, or about a
 * meeting that staff recorded after the event. That covers the notice, the calendar invite,
 * the attendance reminder and the cancellation. Emails to staff (the lead's reminders) are not
 * affected.
 *
 * One exception (owner's choice, 14 Dec 2026, "Go with 2"): the minutes always come after the
 * meeting, so when the notice went out from VCFO Suite, the request to sign the minutes or a
 * resolution, its reminder and the signed final copy can still go to the directors. A meeting
 * whose notice never went out from VCFO Suite (recorded after the event) gets none of these;
 * staff upload the copy the directors signed outside VCFO Suite.
 *
 * A meeting is "recorded after the event" when it is held but its notice never went out from
 * VCFO Suite. The normal path only reaches "held" from "sent", which sets `sentAt`, so a held
 * meeting with no `sentAt` was recorded with "This meeting already happened".
 *
 * Pure: no React and no db, so the server and the screens share it.
 */

/** The error code the routes return when the rule stops a director email. */
export const DIRECTOR_EMAIL_BLOCKED = 'past_meeting_no_director_email';

/** The line staff see when the rule stops an email. */
export const DIRECTOR_EMAIL_BLOCKED_MESSAGE =
  'This meeting is in the past, so no email goes to the directors. Upload the copy the directors signed instead.';

export interface PastMeetingFacts {
  meetingDate: string;
  status: string;
  sentAt: Date | string | null;
}

/** Held, with no notice sent from VCFO Suite: recorded with "This meeting already happened". */
export function recordedAfterEvent(m: Pick<PastMeetingFacts, 'status' | 'sentAt'>): boolean {
  return m.status === 'held' && !m.sentAt;
}

/** True when no email may go to any director about this meeting (`today` is an IST date). */
export function directorEmailBlocked(m: PastMeetingFacts, today: string): boolean {
  return m.meetingDate < today || recordedAfterEvent(m);
}

/**
 * True when the minutes emails (sign request, signing reminder, final copy) may not go to the
 * directors: the notice never went out from VCFO Suite.
 */
export function minutesEmailBlocked(m: Pick<PastMeetingFacts, 'sentAt'>): boolean {
  return !m.sentAt;
}

/** The decisions a recorded first board meeting can carry, which later steps read. */
export const PAST_RESOLUTIONS = [
  { id: 'auditor', label: 'First auditor appointed' },
  { id: 'bank', label: 'Bank account opening approved' },
  { id: 'share-allotment', label: 'Shares allotted to the subscribers' },
] as const;

export type PastResolutionId = (typeof PAST_RESOLUTIONS)[number]['id'];

export function isPastResolutionId(v: string): v is PastResolutionId {
  return PAST_RESOLUTIONS.some((r) => r.id === v);
}

/** The labels of the ticked decisions, in the form's order. */
export function pastResolutionLabels(ids: readonly string[]): string[] {
  return PAST_RESOLUTIONS.filter((r) => ids.includes(r.id)).map((r) => r.label);
}

/**
 * Sec 174 quorum for the directors ticked as present: `ok` when enough were present, with the
 * count needed. With no directors on record there is nothing to check.
 */
export function presentQuorum(presentCount: number, directorCount: number): { ok: boolean; needed: number } {
  const needed = quorumNeeded(directorCount);
  return { ok: directorCount === 0 || presentCount >= needed, needed };
}
