import { inngest } from './client';
import { quietHoursEnd } from '@/lib/notify/prefs-gate';
import { deliverLeaveNoticeBell, LEAVE_NOTICE_EVENT, sendLeaveNoticeEmail, type LeaveNoticeRequest } from '@/lib/approvals/leave-notice';
import { PAUSED, skipWhenPaused } from '@/jobs/dev-controls';

/**
 * Event: someone saved a leave and named a delegate (owner answer Q6). The delegate gets a bell at
 * once and one email after their quiet hours. A leave cancelled in the meantime sends nothing.
 * Registered in app/api/inngest/route.ts.
 */
export const staffLeaveNotice = inngest.createFunction(
  { id: 'staff-leave-notice' },
  { event: LEAVE_NOTICE_EVENT },
  async ({ event, step }) => {
    if (await skipWhenPaused(step)) return PAUSED;
    const { leaveId } = event.data as unknown as LeaveNoticeRequest;
    const target = await step.run('load', async () => {
      const { systemLeaveNoticeTarget } = await import('@/db/repositories/staff-leave');
      return systemLeaveNoticeTarget(leaveId);
    });
    if (!target) return { sent: 0 };
    await step.run('bell', () => deliverLeaveNoticeBell(leaveId));
    const q = target.delegate.quiet;
    const wake = quietHoursEnd({ quietHours: q.quietHours, quietStart: q.quietStart, quietEnd: q.quietEnd, tz: q.tz, whatsapp: {} }, new Date());
    if (wake) await step.sleepUntil('quiet', wake);
    const ok = await step.run('email', () => sendLeaveNoticeEmail(leaveId));
    return { sent: ok ? 1 : 0 };
  },
);
