/**
 * Milestone-only step notifications (owner decision, 12 Dec 2026).
 *
 * Before this, every pre-incorporation step submit sent a pop-up to the client, the lead, the
 * managers and the admins, and an email. Now only the milestone steps below do that. A submit on
 * any other pre-incorporation step is a progress update: it stays in the bell as unread, it does
 * not pop up, and it sends no email.
 *
 * Requests that need someone to act are never progress updates, so they keep their pop-up and
 * email: an approval request, a send-back, a change request, a step that waits on the lead's NIC
 * codes, a step that opens for the client, and a reopened step. Only `step_submitted` on a step
 * that is not a milestone turns quiet.
 *
 * Each person can choose "All updates" in Profile › Notifications (Settings › Notifications for
 * clients). Their progress rows then pop up again. The choice does not bring back the email.
 *
 * Kept pure (no `db`, no React) so the server fan-out, the client toast and the tests read one
 * answer. Do not write a milestone step list anywhere else.
 */

/** The pre-incorporation steps whose submit or share still sends a pop-up and an email. */
export const MILESTONE_STEP_IDS: ReadonlySet<string> = new Set([
  /** Draft Board Resolution: approved by the manager and shared with the client. */
  'pre-2',
  /** Signed Board Resolution. */
  'pre-3',
  /** Name Approval. */
  'pre-5',
  /** SPICe+ Filing. */
  'pre-10',
  /** MCA Remarks. */
  'pre-11',
  /** Certificate of Incorporation. */
  'pre-12',
]);

export function isMilestoneStep(itemId: string | null | undefined): boolean {
  return MILESTONE_STEP_IDS.has((itemId ?? '').trim());
}

/**
 * True when the event only reports progress: a direct-flow submit on a pre-incorporation step that
 * is not a milestone. Such an event writes quiet bell rows and sends no email. Steps outside
 * pre-incorporation keep their usual notifications.
 */
export function isProgressOnlyStepUpdate(event: string, itemId: string | null | undefined): boolean {
  const id = (itemId ?? '').trim();
  return event === 'step_submitted' && id.startsWith('pre-') && !isMilestoneStep(id);
}

/** The person's choice for step pop-ups. "milestones" is the default for everyone. */
export type StepPopupMode = 'milestones' | 'all';

export const DEFAULT_STEP_POPUP_MODE: StepPopupMode = 'milestones';

export function isStepPopupMode(value: unknown): value is StepPopupMode {
  return value === 'milestones' || value === 'all';
}
