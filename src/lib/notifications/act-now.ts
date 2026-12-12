/**
 * "ACT NOW" NOTICES (owner answer Q8, 12 Dec 2026).
 *
 * WhatsApp is a nudge, and it now goes only for a notice that needs the recipient to act now.
 * Every other notice reaches the person by the bell and by email only. Email stays the system of
 * record (CLAUDE.md rule 6), so this rule never removes an email.
 *
 * A notice needs the recipient to act now when it is one of these four:
 *
 * | Reason           | What it is                                         | Events today                                     |
 * |------------------|----------------------------------------------------|--------------------------------------------------|
 * | approval_waiting | an approval waits on the recipient                 | `lead_requested_review`, `client_fill_requested` (to a manager); `step_awaiting_client_approval` (to the client); task `submitted` (to the reviewer) |
 * | sent_back        | work was sent back to the recipient                | `review_rejected`, `client_change_requested`, `client_fill_declined`; task `sent_back` |
 * | due              | an item of theirs is overdue or due today          | `compliance_overdue`; `compliance_due_monthly` / `_quarterly` only when due today (days to due 0 or less) |
 * | client_action    | the client has to do something                     | `client_reminder`, `welcome`, `client_fill_approved`, `request_created`, `unlocked` |
 *
 * Not "act now" (bell and email only): `coi_issued` and `document_delivered` (news), a due date
 * that is still days away, approvals, acceptances, uploads, comments and every progress update.
 *
 * PURE: no db, no env, no clock. The only caller that sends is `queueWhatsAppSend`
 * (`src/lib/notify/send-whatsapp.ts`); the bell and email paths may read it too.
 */

export type ActNowReason = 'approval_waiting' | 'sent_back' | 'due' | 'client_action';

export interface ActNowNotice {
  /**
   * The event: a WhatsApp event (`NotifyEvent`), an engagement process event
   * (`EngagementProcessEvent`), or a compliance task event prefixed `task.` (`task.sent_back`).
   */
  event: string;
  /** Days from today (India time) to the item's due date; 0 is today, negative is overdue. */
  daysToDue?: number | null;
}

const REASON_BY_EVENT: Readonly<Record<string, ActNowReason>> = {
  // An approval waits on the recipient.
  lead_requested_review: 'approval_waiting',
  client_fill_requested: 'approval_waiting',
  step_awaiting_client_approval: 'approval_waiting',
  'task.submitted': 'approval_waiting',
  // Sent back to the recipient.
  review_rejected: 'sent_back',
  client_change_requested: 'sent_back',
  client_fill_declined: 'sent_back',
  'task.sent_back': 'sent_back',
  // Overdue: always now.
  compliance_overdue: 'due',
  // The client has to do something.
  client_reminder: 'client_action',
  welcome: 'client_action',
  client_fill_approved: 'client_action',
  request_created: 'client_action',
  unlocked: 'client_action',
};

/** Due-date reminders: "act now" only on the day itself or after it. */
const DUE_REMINDER_EVENTS: ReadonlySet<string> = new Set(['compliance_due_monthly', 'compliance_due_quarterly']);

/** Why the notice needs the recipient to act now, or null when it does not. */
export function actNowReason(notice: ActNowNotice): ActNowReason | null {
  const event = notice.event.trim();
  if (DUE_REMINDER_EVENTS.has(event)) {
    const days = notice.daysToDue;
    return typeof days === 'number' && Number.isFinite(days) && days <= 0 ? 'due' : null;
  }
  return REASON_BY_EVENT[event] ?? null;
}

/** True when the notice needs the recipient to act now: the only notices WhatsApp carries. */
export function needsActionNow(notice: ActNowNotice): boolean {
  return actNowReason(notice) !== null;
}
