import { inngest } from './client';
import { systemApprovalAlertRecipients, systemEscalationAlertRecipients, type AlertRecipient } from '@/db/repositories/staff-alerts';
import { quietHoursEnd } from '@/lib/notify/prefs-gate';
import { STAFF_ALERT_EVENT, type StaffAlertRequest } from '@/lib/notify/staff-alerts';
import { sendStaffAlertEmail } from '@/lib/notify/staff-alerts-send';
import { PAUSED, skipWhenPaused } from '@/jobs/dev-controls';

/**
 * Event: one staff alert (`src/lib/notify/staff-alerts.ts`), queued after an approval starts
 * waiting or an escalation opens. Each recipient (with the alert switched on) gets one email
 * through `sendEmail`, the system of record; there is no WhatsApp for these alerts. Inside a
 * recipient's quiet hours the job sleeps until the window ends, then sends.
 *
 * Registered in app/api/inngest/route.ts.
 */

export { alertHref } from '@/lib/notify/staff-alerts-send';

export const staffAlerts = inngest.createFunction(
  { id: 'staff-alerts' },
  { event: STAFF_ALERT_EVENT },
  async ({ event, step }) => {
    if (await skipWhenPaused(step)) return PAUSED;
    const request = event.data as unknown as StaffAlertRequest;
    const plan = await step.run('load-recipients', async () =>
      request.kind === 'approval'
        ? systemApprovalAlertRecipients(request.engagementDbId)
        : systemEscalationAlertRecipients(request.engagementDbId, request.assignedTo),
    );
    if (!plan || plan.recipients.length === 0) return { sent: 0 };

    let sent = 0;
    for (const person of plan.recipients as AlertRecipient[]) {
      const wake = quietHoursEnd({ ...person.quiet, whatsapp: {} }, new Date());
      if (wake) await step.sleepUntil(`quiet-${person.profileId}`, wake);
      const ok = await step.run(`send-${person.profileId}`, async () =>
        sendStaffAlertEmail(request, plan.companyName, person),
      );
      if (ok) sent += 1;
    }
    return { sent };
  },
);
