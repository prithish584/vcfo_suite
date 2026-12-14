import { approvalLinkPath, signApprovalLink } from '@/lib/approvals/action-token';
import { emailButton, emailInk, escapeHtml } from '@/lib/email/email-layout';
import { siteUrl } from '@/lib/site-url';

/**
 * The Approve and Send back buttons of one step in an approval email (owner answer Q12). Each
 * recipient gets their own pair, signed for them alone, so the buttons only go in an email with
 * one recipient (the staff alert and the reminders send one email per person).
 */

export interface StepActionInput {
  approverId: string;
  engagementDbId: string;
  stepId: string;
  stepTitle: string;
  /** The round of waiting: the step's "waiting since" stamp. */
  since: string;
}

export interface StepActionLinks {
  stepTitle: string;
  approve: string;
  sendBack: string;
}

export function stepActionLinks(input: StepActionInput, now: number = Date.now()): StepActionLinks {
  const base = siteUrl();
  const sign = (action: 'accept' | 'reject') =>
    `${base}${approvalLinkPath(
      signApprovalLink(
        { approverId: input.approverId, engagementDbId: input.engagementDbId, stepId: input.stepId, action, since: input.since },
        now,
      ),
    )}`;
  return { stepTitle: input.stepTitle, approve: sign('accept'), sendBack: sign('reject') };
}

/** HTML: one row per step, its title and its two buttons. Empty for no steps. */
export function stepActionsHtml(steps: readonly StepActionLinks[]): string {
  if (steps.length === 0) return '';
  const rows = steps
    .map(
      (s) => `<tr>
  <td style="padding:10px 0 0;">${emailInk(escapeHtml(s.stepTitle), 500)}<br />
    ${emailButton('Approve', s.approve, { margin: '8px 8px 0 0' })}${emailButton('Send back', s.sendBack, { variant: 'secondary', margin: '8px 0 0' })}
  </td>
</tr>`,
    )
    .join('');
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:12px 0 0;border-collapse:collapse;">${rows}</table>`;
}

/** Plain text lines for the same buttons. */
export function stepActionsText(steps: readonly StepActionLinks[]): string {
  return steps.map((s) => `${s.stepTitle}\nApprove: ${s.approve}\nSend back: ${s.sendBack}`).join('\n\n');
}
