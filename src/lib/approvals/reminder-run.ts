import 'server-only';
import type { AlertRecipient } from '@/db/repositories/staff-alerts';
import { dueReminders, type DueReminder, type ReminderKind } from '@/lib/approvals/reminders';
import { stepActionLinks, stepActionsHtml, stepActionsText } from '@/lib/approvals/action-links';
import { buildApprovalReminderEmail, type ReminderLine } from '@/lib/approvals/reminder-email';
import { waitedLabel } from '@/lib/approvals/reminders';
import { stepPathForRole } from '@/lib/projects/project-step-path';

/**
 * The work of the hourly `approval-reminders` job (owner answer Q5), split into the job's steps:
 *
 *   plan    — every approval waiting on a manager, the rounds due now (24 and 48 hours), minus
 *             rounds already in `approval_reminder_log`.
 *   deliver — claim each round (unique key; a round another run claimed is skipped), put a bell
 *             in each recipient's inbox, and gather one email per person and kind.
 *   email   — one email per person (the system of record), sent after the person's quiet hours;
 *             a review step carries that person's own signed Approve and Send back buttons (Q12).
 */

export interface PlannedReminder extends DueReminder {
  itemId: string;
  appId: string;
  slug: string;
  companyName: string;
  title: string;
  review: boolean;
}

export interface ReminderEmailPlan {
  profileId: string;
  email: string;
  name: string;
  role: string;
  quiet: AlertRecipient['quiet'];
  kind: ReminderKind;
  lines: PlannedReminder[];
}

export async function planApprovalReminders(now: Date): Promise<PlannedReminder[]> {
  const repo = await import('@/db/repositories/approval-flow');
  const waiting = await repo.systemWaitingApprovals();
  if (waiting.length === 0) return [];
  const sent = await repo.systemSentReminderKeys(waiting.map((w) => w.engagementDbId));
  const due = dueReminders(waiting, now, sent);
  const byStep = new Map(waiting.map((w) => [`${w.engagementDbId}:${w.stepId}`, w]));
  return due.map((d) => {
    const w = byStep.get(`${d.engagementDbId}:${d.stepId}`)!;
    return { ...d, itemId: w.itemId, appId: w.appId, slug: w.slug, companyName: w.companyName, title: w.title, review: w.review };
  });
}

function bellCopy(r: PlannedReminder): { title: string; body: string } {
  const what = `${r.title} for ${r.companyName}`;
  return r.kind === 'remind'
    ? { title: `Approval waiting ${waitedLabel(r.hours)}`, body: what }
    : { title: `Approval overdue: waiting ${waitedLabel(r.hours)}`, body: what };
}

/** Claim, bell, and gather the emails. A round that cannot be claimed sends nothing. */
export async function deliverApprovalReminders(plan: readonly PlannedReminder[]): Promise<ReminderEmailPlan[]> {
  const repo = await import('@/db/repositories/approval-flow');
  const { createNotificationsForUsers } = await import('@/db/repositories/notifications');
  const emails = new Map<string, ReminderEmailPlan>();
  for (const r of plan) {
    if (!(await repo.systemClaimReminder(r))) continue;
    const audience = r.kind === 'remind' ? await repo.systemReminderAudience(r.engagementDbId) : await repo.systemEscalationAudience(r.engagementDbId);
    const copy = bellCopy(r);
    try {
      await createNotificationsForUsers(
        audience.bell.map((p) => ({
          userId: p.profileId,
          kind: 'checklist.submit' as const,
          title: copy.title,
          body: copy.body,
          engagementId: r.appId,
          companyName: r.companyName,
          itemId: r.itemId,
          href: stepPathForRole(p.role, { id: r.appId, slug: r.slug }, r.itemId),
        })),
      );
    } catch (err) {
      console.warn('[approval-reminders] bell failed', r.kind, err instanceof Error ? err.message : err);
    }
    for (const person of audience.email) {
      const key = `${person.profileId}:${r.kind}`;
      const entry = emails.get(key) ?? { ...person, kind: r.kind, lines: [] };
      entry.lines.push(r);
      emails.set(key, entry);
    }
    await repo.systemSetReminderReach(r, new Set([...audience.bell.map((p) => p.profileId), ...audience.email.map((p) => p.profileId)]).size);
  }
  return [...emails.values()];
}

/** The Approvals page of a role. */
export function approvalsPath(role: string): string {
  return role === 'manager' ? '/app/manager/approvals' : '/app/admin/approvals';
}

/** Build one person's reminder email. Buttons only on review steps (a manager decides them). */
export function reminderEmailFor(person: ReminderEmailPlan, now: number = Date.now()): { subject: string; html: string; text: string } {
  const lines: ReminderLine[] = person.lines.map((r) => {
    let actions: ReminderLine['actions'];
    if (r.review) {
      const links = [
        stepActionLinks(
          { approverId: person.profileId, engagementDbId: r.engagementDbId, stepId: r.itemId, stepTitle: r.title, since: r.since },
          now,
        ),
      ];
      actions = { html: stepActionsHtml(links), text: stepActionsText(links) };
    }
    return { companyName: r.companyName, title: r.title, hours: r.hours, actions };
  });
  return buildApprovalReminderEmail({ kind: person.kind, recipientName: person.name, lines, href: approvalsPath(person.role) });
}

export async function sendReminderEmail(person: ReminderEmailPlan): Promise<boolean> {
  try {
    const copy = reminderEmailFor(person);
    const { sendEmail } = await import('@/lib/email/send-email');
    const res = await sendEmail({
      to: person.email,
      subject: copy.subject,
      html: copy.html,
      text: copy.text,
      purpose: person.kind === 'remind' ? 'approval.reminder' : 'approval.escalation',
    });
    return res.ok || Boolean(res.skipped);
  } catch (err) {
    console.warn('[approval-reminders] email failed', person.profileId, err instanceof Error ? err.message : err);
    return false;
  }
}
