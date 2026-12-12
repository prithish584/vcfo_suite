/**
 * APPROVAL REMINDERS (owner answer Q5, Dec 2026). Pure rules for the hourly `approval-reminders`
 * job (`src/jobs/approval-reminders.ts`):
 *
 *   - An approval that has waited REMIND_AFTER_HOURS reminds the people who can decide it (the
 *     engagement's managers, or their delegates while they are on leave).
 *   - An approval that has waited ESCALATE_AFTER_HOURS escalates one level up the firm's chart:
 *     the admin each manager reports to (`profiles.reports_to_admin_id`), or every firm admin
 *     when a manager reports to nobody.
 *
 * Each reminder and escalation goes once for one round of waiting. A round is named by the step's
 * own "waiting since" stamp, so a step that is sent back and asked again starts a new round with
 * fresh reminders. The job claims a round in `approval_reminder_log` before it sends, so two runs
 * never send the same one twice.
 */

export const REMIND_AFTER_HOURS = 24;
export const ESCALATE_AFTER_HOURS = 48;

export type ReminderKind = 'remind' | 'escalate';

const HOUR_MS = 3_600_000;

/** One approval that waits on a manager, as the job reads it. */
export interface WaitingApproval {
  engagementDbId: string;
  stepId: string;
  /** When this round started waiting (ISO). Null when the step carries no stamp. */
  since: string | null;
}

export interface DueReminder extends WaitingApproval {
  since: string;
  kind: ReminderKind;
  /** Whole hours waited at `now`. */
  hours: number;
}

/** The round key: one reminder of each kind per engagement, step and round. */
export function reminderKey(r: Pick<DueReminder, 'engagementDbId' | 'stepId' | 'kind' | 'since'>): string {
  return `${r.engagementDbId}:${r.stepId}:${r.kind}:${r.since}`;
}

/** Whole hours from `since` to `now`, or null for a missing or unreadable stamp. */
export function hoursWaiting(since: string | null | undefined, now: Date): number | null {
  if (!since) return null;
  const start = Date.parse(since);
  if (!Number.isFinite(start)) return null;
  const ms = now.getTime() - start;
  if (ms < 0) return 0;
  return Math.floor(ms / HOUR_MS);
}

/**
 * The reminders and escalations due at `now`, leaving out every round in `alreadySent` (keys from
 * `reminderKey`). An approval past 48 hours that never had its 24-hour reminder (for example when
 * the job was off) gets both in the same run: the approvers hear it and so does the level above.
 */
export function dueReminders(
  waiting: readonly WaitingApproval[],
  now: Date,
  alreadySent: ReadonlySet<string> = new Set(),
): DueReminder[] {
  const out: DueReminder[] = [];
  const seen = new Set<string>();
  for (const w of waiting) {
    const hours = hoursWaiting(w.since, now);
    if (hours === null || !w.since) continue;
    const kinds: ReminderKind[] = [];
    if (hours >= REMIND_AFTER_HOURS) kinds.push('remind');
    if (hours >= ESCALATE_AFTER_HOURS) kinds.push('escalate');
    for (const kind of kinds) {
      const due: DueReminder = { ...w, since: w.since, kind, hours };
      const key = reminderKey(due);
      if (alreadySent.has(key) || seen.has(key)) continue;
      seen.add(key);
      out.push(due);
    }
  }
  return out;
}

/** "26 hours" or "3 days", for the reminder's words. */
export function waitedLabel(hours: number): string {
  if (hours < 48) return `${hours} hour${hours === 1 ? '' : 's'}`;
  const days = Math.floor(hours / 24);
  return `${days} days`;
}
