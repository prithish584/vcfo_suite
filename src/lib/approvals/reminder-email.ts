import { emailParagraph, escapeHtml, renderEmailDocument } from '@/lib/email/email-layout';
import { siteUrl } from '@/lib/site-url';
import { waitedLabel, type ReminderKind } from '@/lib/approvals/reminders';

/**
 * The approval reminder (24 hours) and escalation (48 hours) emails, and the delegate's notice
 * when someone names them while on leave. One email per person; each step line carries that
 * person's own Approve and Send back buttons when the step is a review they can decide.
 */

export interface ReminderLine {
  companyName: string;
  title: string;
  hours: number;
  /** This person's buttons for the step, already rendered; absent for a "send to client" ask. */
  actions?: { html: string; text: string };
}

function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || 'there';
}

export function buildApprovalReminderEmail(input: {
  kind: ReminderKind;
  recipientName: string;
  lines: ReminderLine[];
  /** Path inside the app for "Open approvals". */
  href: string;
}): { subject: string; html: string; text: string } {
  const n = input.lines.length;
  const first = input.lines[0];
  const remind = input.kind === 'remind';
  const subject = remind
    ? n === 1 && first
      ? `Reminder: ${first.title} for ${first.companyName} is waiting for your approval`
      : `Reminder: ${n} approvals are waiting for you`
    : n === 1 && first
      ? `Overdue approval: ${first.title} for ${first.companyName}`
      : `Overdue approvals: ${n} steps have waited over 2 days`;
  const lead = remind
    ? n === 1
      ? 'This approval is still waiting for you.'
      : `These ${n} approvals are still waiting for you.`
    : n === 1
      ? 'This approval has waited more than 2 days. Please decide it or ask the manager.'
      : `These ${n} approvals have waited more than 2 days. Please decide them or ask the managers.`;
  const link = `${siteUrl()}${input.href}`;
  const lineHtml = (l: ReminderLine) =>
    emailParagraph(`<b>${escapeHtml(l.companyName)}</b>: ${escapeHtml(l.title)}. Waiting ${escapeHtml(waitedLabel(l.hours))}.`) + (l.actions?.html ?? '');
  const lineText = (l: ReminderLine) =>
    [`${l.companyName}: ${l.title}. Waiting ${waitedLabel(l.hours)}.`, l.actions?.text].filter(Boolean).join('\n');
  const off = remind ? 'Approvals waiting' : 'Escalations';
  return {
    subject,
    html: renderEmailDocument({
      eyebrow: remind ? 'Approval reminder' : 'Approval overdue',
      title: remind ? 'Still waiting for your approval' : 'Approval overdue',
      bodyHtml:
        emailParagraph(`Hi ${escapeHtml(firstName(input.recipientName))},`) + emailParagraph(escapeHtml(lead)) + input.lines.map(lineHtml).join(''),
      cta: { label: 'Open approvals', href: link },
      footerNote: `You get this email because "${off}" is on in your Profile notifications.`,
    }),
    text: [`Hi ${firstName(input.recipientName)},`, lead, ...input.lines.map(lineText), `Open approvals: ${link}`, `You get this email because "${off}" is on in your Profile notifications.`].join(
      '\n\n',
    ),
  };
}

export function buildLeaveDelegateEmail(input: {
  recipientName: string;
  leaverName: string;
  range: string;
  href: string;
}): { subject: string; html: string; text: string } {
  const subject = `You cover for ${input.leaverName}: ${input.range}`;
  const body = `${input.leaverName} is on leave ${input.range} and named you as the delegate. You will see their projects, approvals and reminders until they return.`;
  const link = `${siteUrl()}${input.href}`;
  return {
    subject,
    html: renderEmailDocument({
      eyebrow: 'Delegate',
      title: `You cover for ${input.leaverName}`,
      bodyHtml: emailParagraph(`Hi ${escapeHtml(firstName(input.recipientName))},`) + emailParagraph(escapeHtml(body)),
      cta: { label: 'Open VCFO Suite', href: link },
    }),
    text: [`Hi ${firstName(input.recipientName)},`, body, `Open VCFO Suite: ${link}`].join('\n\n'),
  };
}
