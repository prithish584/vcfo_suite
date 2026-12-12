import 'server-only';

import { checklist } from '@/data/checklist';
import type { AlertRecipient } from '@/db/repositories/staff-alerts';
import { buildStaffAlertEmail, type StaffAlertRequest } from '@/lib/notify/staff-alerts';

/**
 * One staff alert email per recipient, shared by the `staff-alerts` job and the in-process send
 * that runs when Inngest is off (BUG-13).
 */

const TITLE = new Map(checklist.map((item) => [item.id, item.title]));

/** Where the alert link opens for the recipient's role. */
export function alertHref(kind: 'approval' | 'escalation', role: string): string {
  if (kind === 'approval') return '/app/manager/approvals';
  return role === 'super_admin' ? '/app/super/risks' : '/app/admin/dashboard';
}

/** Sends one recipient's alert email. True when it went (or the mailer skipped it on purpose). */
export async function sendStaffAlertEmail(
  request: StaffAlertRequest,
  companyName: string,
  person: AlertRecipient,
): Promise<boolean> {
  const { sendEmail } = await import('@/lib/email/send-email');
  const copy = buildStaffAlertEmail({
    kind: request.kind,
    recipientName: person.name,
    companyName,
    stepTitles: request.kind === 'approval' ? request.stepIds.map((id) => TITLE.get(id) ?? id) : undefined,
    reason: request.kind === 'escalation' ? request.reason : undefined,
    href: alertHref(request.kind, person.role),
  });
  const res = await sendEmail({
    to: person.email,
    subject: copy.subject,
    html: copy.html,
    text: copy.text,
    purpose: request.kind === 'approval' ? 'alert.approval' : 'alert.escalation',
  });
  return res.ok || Boolean(res.skipped);
}

/**
 * Sends an alert in this process, for when Inngest is off or refuses the event: the alert was lost
 * before. It cannot wait out a person's quiet hours as the job does, so a person inside them is
 * skipped with a log; the step still waits in their approvals list. Never throws.
 */
export async function sendStaffAlertNow(request: StaffAlertRequest): Promise<number> {
  try {
    const repo = await import('@/db/repositories/staff-alerts');
    const { quietHoursEnd } = await import('@/lib/notify/prefs-gate');
    const plan =
      request.kind === 'approval'
        ? await repo.systemApprovalAlertRecipients(request.engagementDbId)
        : await repo.systemEscalationAlertRecipients(request.engagementDbId, request.assignedTo);
    if (!plan) return 0;
    let sent = 0;
    for (const person of plan.recipients) {
      if (quietHoursEnd({ ...person.quiet, whatsapp: {} }, new Date())) {
        console.log('[staff-alerts] quiet hours, not sent (no background queue)', request.kind, person.profileId);
        continue;
      }
      if (await sendStaffAlertEmail(request, plan.companyName, person)) sent += 1;
    }
    return sent;
  } catch (err) {
    console.error('[staff-alerts] in-process send failed', request.kind, err);
    return 0;
  }
}
