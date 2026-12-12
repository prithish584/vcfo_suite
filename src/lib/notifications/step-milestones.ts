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
  return majorStepsFor().incorporation.has((itemId ?? '').trim());
}

/*
 * MAJOR STEPS (owner answer Q9, 12 Dec 2026): one fixed list for the whole firm today, kept as a
 * code constant. Every reader goes through `majorStepsFor(firm)`, which takes the firm's settings
 * and ignores them for now. A per-firm list can be added later by reading a `majorSteps` override
 * there; no caller changes.
 *
 * | Area           | Keys                                     | What a key names                                   |
 * |----------------|------------------------------------------|----------------------------------------------------|
 * | incorporation  | pre-2, pre-3, pre-5, pre-10, pre-11, pre-12 | checklist step ids (`MILESTONE_STEP_IDS`)       |
 * | registrations  | needs-you, filed, query, approved, rejected | the client status a registration moves to (`ClientRegStatus`) |
 * | compliances    | submitted, filed, acknowledged           | the statutory flow keys of `statutorySteps`        |
 * | compliance task events | created, assigned, submitted, sent_back, client_uploaded | `ComplianceTaskEvent` |
 *
 * Minor, by leaving them out: a registration moving to "in progress" or "not started"; a filing
 * "data from client" or "prepared" or "approved" tick; a task approved or commented on.
 */

/** The areas a major-step list covers. */
export type MajorStepArea = 'incorporation' | 'registrations' | 'compliances' | 'complianceTaskEvents';

export type MajorStepPlan = Readonly<Record<MajorStepArea, ReadonlySet<string>>>;

/** The firm's fixed list (Q9). Do not write a major-step list anywhere else. */
export const DEFAULT_MAJOR_STEPS: MajorStepPlan = {
  incorporation: MILESTONE_STEP_IDS,
  registrations: new Set(['needs-you', 'filed', 'query', 'approved', 'rejected']),
  compliances: new Set(['submitted', 'filed', 'acknowledged']),
  complianceTaskEvents: new Set(['created', 'assigned', 'submitted', 'sent_back', 'client_uploaded']),
};

/**
 * The firm's notification settings, as far as major steps go. Nothing stores this yet; the shape
 * is here so a later per-firm list has one place to land (for example a `firms.settings` jsonb).
 */
export type FirmMajorStepSettings = {
  majorSteps?: Partial<Record<MajorStepArea, readonly string[]>> | null;
} | null;

/**
 * The major steps for a firm. Today every firm gets the fixed list, whatever `firm` says, so the
 * answer is the same with or without settings.
 */
export function majorStepsFor(_firm?: FirmMajorStepSettings): MajorStepPlan {
  return DEFAULT_MAJOR_STEPS;
}

/** True when `key` is a major step in `area` for this firm. */
export function isMajorStep(area: MajorStepArea, key: string | null | undefined, firm?: FirmMajorStepSettings): boolean {
  return majorStepsFor(firm)[area].has((key ?? '').trim());
}

/** The weight of a registration moving to a new client status (`ClientRegStatus`). */
export function registrationStatusWeight(status: string, firm?: FirmMajorStepSettings): NotificationWeight {
  return isMajorStep('registrations', status, firm) ? 'major' : 'minor';
}

/** The weight of a statutory filing reaching one of its flow steps (`statutorySteps` keys). */
export function statutoryStepWeight(stepKey: string, firm?: FirmMajorStepSettings): NotificationWeight {
  return isMajorStep('compliances', stepKey, firm) ? 'major' : 'minor';
}

/**
 * Registrations and compliances (owner's plan, 12 Dec 2026). Every notification is either major
 * (it pops up and, where the event mails at all, emails) or minor (it stays in the bell as unread,
 * silent, with no email). "All updates" brings the pop-up back for minor rows, never the email.
 * Requests to act are always major, whatever the switch says.
 *
 * | Event                                              | To            | Weight | Event or kind today                         |
 * |----------------------------------------------------|---------------|--------|---------------------------------------------|
 * | Lead submits for review                            | managers      | major  | `lead_requested_review`, task `submitted`   |
 * | Manager requests changes or rejects                | lead          | major  | `review_rejected`, task `sent_back`         |
 * | Client action needed                               | client        | major  | `step_awaiting_client_approval`, `client_fill_approved`, `request_created`, `unlocked` |
 * | Client approves or uploads                         | lead, manager | major  | `client_approved_step`, `phase_approved`, `client_uploaded`, `client_change_requested`, task `client_uploaded` |
 * | Filing overdue                                     | owner         | major  | `compliance.reminder` (reminder jobs)       |
 * | Task assigned                                      | owner         | major  | task `created`, `assigned`                  |
 * | Manager accepts a registration step                | lead, client  | minor  | `review_accepted` on a `reg-` step          |
 * | Manager approves a compliance task                 | owner         | minor  | task `approved`                             |
 * | Comment                                            | owner         | minor  | task `comment`                              |
 * | Draft, edit, staff file added                      | —             | —      | sends nothing today                         |
 *
 * Not expressible yet (no event or kind writes them): application filed with ARN, return filed
 * with acknowledgement, registration granted, department query or rejection. Each needs its own
 * event before it can be classed.
 */
export type NotificationWeight = 'major' | 'minor';

/** Phase 4 registration steps (`reg-*`): each step is one registration (GST, PF, ESI and so on). */
export function isRegistrationStep(itemId: string | null | undefined): boolean {
  return (itemId ?? '').trim().startsWith('reg-');
}

/** The weight of an engagement event on one step (see the table above). */
export function engagementEventWeight(event: string, itemId: string | null | undefined): NotificationWeight {
  const id = (itemId ?? '').trim();
  // A minor pre-incorporation step submitted (the first milestone-only rule).
  if (event === 'step_submitted' && id.startsWith('pre-') && !isMilestoneStep(id)) return 'minor';
  // The manager accepts a registration step. The client's turn comes as its own major event
  // (`step_awaiting_client_approval`), so the acceptance itself is the team's record.
  if (event === 'review_accepted' && isRegistrationStep(id)) return 'minor';
  return 'major';
}

/**
 * True when the event only reports progress. Such an event writes quiet bell rows and sends no
 * email (`notify-engagement-event.ts` reads this). Requests to act are never progress updates.
 */
export function isProgressOnlyStepUpdate(event: string, itemId: string | null | undefined): boolean {
  return engagementEventWeight(event, itemId) === 'minor';
}

/** What happened to a non-statutory compliance task (`compliance.task` bell rows). */
export type ComplianceTaskEvent = 'created' | 'assigned' | 'submitted' | 'approved' | 'sent_back' | 'comment' | 'client_uploaded';

/** The weight of a compliance task event: an approval or a comment is minor. */
export function complianceTaskEventWeight(event: ComplianceTaskEvent, firm?: FirmMajorStepSettings): NotificationWeight {
  return isMajorStep('complianceTaskEvents', event, firm) ? 'major' : 'minor';
}

/** The person's choice for step pop-ups. "milestones" is the default for everyone. */
export type StepPopupMode = 'milestones' | 'all';

export const DEFAULT_STEP_POPUP_MODE: StepPopupMode = 'milestones';

export function isStepPopupMode(value: unknown): value is StepPopupMode {
  return value === 'milestones' || value === 'all';
}
