import { inngest } from './client';
import { quietHoursEnd } from '@/lib/notify/prefs-gate';
import {
  deliverApprovalReminders,
  planApprovalReminders,
  sendReminderEmail,
  type PlannedReminder,
  type ReminderEmailPlan,
} from '@/lib/approvals/reminder-run';
import { PAUSED, skipWhenPaused, withRunNow } from '@/jobs/dev-controls';

/**
 * Scheduled, hourly (India time): approval reminders and escalations (owner answer Q5).
 *
 *  1. Plan: every approval waiting on a manager for REMIND_AFTER_HOURS (24) or
 *     ESCALATE_AFTER_HOURS (48), minus rounds already sent (`approval_reminder_log`).
 *  2. Deliver: claim each round before sending (a claimed round is never sent twice), then a bell
 *     to each approver (or their delegate while on leave), or to the admin above for an escalation.
 *  3. Email (the system of record): one email per person and kind, after the person's quiet hours,
 *     with their own Approve and Send back buttons on each review step.
 * Returns early while "Pause all jobs" is on. Registered in app/api/inngest/route.ts.
 */
export const approvalReminders = inngest.createFunction(
  { id: 'approval-reminders' },
  withRunNow('approval-reminders', 'TZ=Asia/Kolkata 0 * * * *'),
  async ({ step }) => {
    if (await skipWhenPaused(step)) return PAUSED;
    const plan = (await step.run('plan', () => planApprovalReminders(new Date()))) as PlannedReminder[];
    if (plan.length === 0) return { reminders: 0, emails: 0 };
    const emails = (await step.run('deliver', () => deliverApprovalReminders(plan))) as ReminderEmailPlan[];

    let sent = 0;
    for (const person of emails) {
      const wake = quietHoursEnd({ ...person.quiet, whatsapp: {} }, new Date());
      if (wake) await step.sleepUntil(`quiet-${person.kind}-${person.profileId}`, wake);
      const ok = await step.run(`email-${person.kind}-${person.profileId}`, () => sendReminderEmail(person));
      if (ok) sent += 1;
    }
    return { reminders: plan.length, emails: sent };
  },
);
