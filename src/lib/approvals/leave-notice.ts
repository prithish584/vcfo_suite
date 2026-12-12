import 'server-only';
import type { Role } from '@/lib/auth';
import { roleHomePath } from '@/lib/auth-routes';
import { leaveRangeLabel } from '@/lib/approvals/leave';
import { buildLeaveDelegateEmail } from '@/lib/approvals/reminder-email';

/**
 * The delegate's notice (owner answer Q6): when someone saves a leave and names a delegate, the
 * delegate gets a bell at once and one email (the system of record). Queued to the Inngest job
 * `staff-leave-notice`, which waits out the delegate's quiet hours; when Inngest is off the notice
 * is sent in this process instead, and an email inside quiet hours is skipped there (the bell
 * still lands), the same rule as the staff alerts.
 */

export const LEAVE_NOTICE_EVENT = 'staff/leave.delegate-named';

export interface LeaveNoticeRequest {
  leaveId: string;
}

/** The bell. Never throws. */
export async function deliverLeaveNoticeBell(leaveId: string): Promise<boolean> {
  try {
    const { systemLeaveNoticeTarget } = await import('@/db/repositories/staff-leave');
    const target = await systemLeaveNoticeTarget(leaveId);
    if (!target) return false;
    const { createNotificationsForUsers } = await import('@/db/repositories/notifications');
    const range = leaveRangeLabel(target.startsOn, target.endsOn);
    await createNotificationsForUsers([
      {
        userId: target.delegate.profileId,
        kind: 'checklist.submit',
        title: `You cover for ${target.leaverName}`,
        body: `${target.leaverName} is on leave ${range}. Their projects and approvals come to you until they return.`,
        engagementId: '',
        companyName: '',
        href: roleHomePath(target.delegate.role as Role),
      },
    ]);
    return true;
  } catch (err) {
    console.warn('[leave-notice] bell failed', err instanceof Error ? err.message : err);
    return false;
  }
}

/** The email. True when sent (or skipped by the dev or demo switch). Never throws. */
export async function sendLeaveNoticeEmail(leaveId: string): Promise<boolean> {
  try {
    const { systemLeaveNoticeTarget } = await import('@/db/repositories/staff-leave');
    const target = await systemLeaveNoticeTarget(leaveId);
    if (!target?.delegate.email) return false;
    const copy = buildLeaveDelegateEmail({
      recipientName: target.delegate.name,
      leaverName: target.leaverName,
      range: leaveRangeLabel(target.startsOn, target.endsOn),
      href: roleHomePath(target.delegate.role as Role),
    });
    const { sendEmail } = await import('@/lib/email/send-email');
    const res = await sendEmail({ to: target.delegate.email, subject: copy.subject, html: copy.html, text: copy.text, purpose: 'staff.leave_delegate' });
    return res.ok || Boolean(res.skipped);
  } catch (err) {
    console.warn('[leave-notice] email failed', err instanceof Error ? err.message : err);
    return false;
  }
}

/** In-process fallback: bell now, email now unless the delegate is in quiet hours. */
export async function sendLeaveNoticeNow(leaveId: string): Promise<void> {
  await deliverLeaveNoticeBell(leaveId);
  try {
    const { systemLeaveNoticeTarget } = await import('@/db/repositories/staff-leave');
    const target = await systemLeaveNoticeTarget(leaveId);
    if (!target) return;
    const { quietHoursEnd } = await import('@/lib/notify/prefs-gate');
    if (quietHoursEnd({ ...target.delegate.quiet, whatsapp: {} }, new Date())) {
      console.log('[leave-notice] quiet hours, email not sent (no background queue)', target.delegate.profileId);
      return;
    }
    await sendLeaveNoticeEmail(leaveId);
  } catch (err) {
    console.warn('[leave-notice] in-process send failed', err instanceof Error ? err.message : err);
  }
}

/** Queue the notice. Never throws: the leave is already saved. */
export async function queueLeaveNotice(request: LeaveNoticeRequest): Promise<void> {
  try {
    const { inngestCanSend } = await import('@/jobs/inngest-can-send');
    if (inngestCanSend()) {
      try {
        const { inngest } = await import('@/jobs/client');
        await inngest.send({ name: LEAVE_NOTICE_EVENT, data: request as unknown as Record<string, unknown> });
        return;
      } catch (err) {
        console.warn('[leave-notice] queue unavailable; sending in this process', err instanceof Error ? err.message.slice(0, 200) : err);
      }
    }
    await sendLeaveNoticeNow(request.leaveId);
  } catch (err) {
    console.error('[leave-notice] queue failed', err);
  }
}
