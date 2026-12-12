import 'server-only';

import {
  extractEmailAddress,
  resolveEmailProvider,
  type SendEmailInput,
  type SendEmailResult,
} from '@/lib/email/send-email-shared';
import { sendViaResend } from '@/lib/email/send-via-resend';
import { sendViaSes } from '@/lib/email/send-via-ses';
import { isDemoEmail } from '@/lib/demo-logins';
import { isDemoRequest } from '@/lib/demo-request';
import { CLIENT_MESSAGES_OFF, gateOutbound } from '@/lib/notify/outbound-gate';

export type {
  EmailAttachment,
  SendEmailInput,
  SendEmailResult,
} from '@/lib/email/send-email-shared';

export {
  formatReplyTo,
  formatFromWithSender,
  companyFromAddress,
} from '@/lib/email/send-email-shared';

/**
 * Single outbound email entry point.
 *
 * - EMAIL_PROVIDER=resend (default) → Resend API
 * - EMAIL_PROVIDER=ses → AWS SES v2
 *
 * Local/dev: missing API key / From → console skip (ok: false, skipped: true).
 *
 * `attachments` is optional; both transports send it (Resend as base64 `attachments`, SES v2
 * as `Simple.Attachments`). Callers that pass none get exactly the old request.
 */
export async function sendEmail(input: SendEmailInput): Promise<SendEmailResult> {
  const result = await sendEmailNoLog(input);
  if (!result.ok && !result.skipped) await keepFailedEmail(input, result);
  return result;
}

/**
 * The same send without keeping a failure: for the developer console's retry and test send,
 * which record their own outcome.
 */
export async function sendEmailNoLog(input: SendEmailInput): Promise<SendEmailResult> {
  const demo = await demoEmailReason(input);
  if (demo) {
    console.log(`[email] demo, not sent (${demo})`, { purpose: input.purpose ?? null, to: list(input.to), cc: input.cc ?? [], subject: input.subject });
    return { ok: false, skipped: true, error: 'demo_login' };
  }
  // Client messages gate (owner, 9 Dec 2026): no mail reaches a client while CLIENT_MESSAGES is off.
  const gate = await gateOutbound({ channel: 'email', to: list(input.to), cc: input.cc, purpose: input.purpose });
  if (!gate.send) {
    console.log('[email] client messages are off, not sent', { purpose: input.purpose ?? null, subject: input.subject });
    return { ok: false, skipped: true, error: CLIENT_MESSAGES_OFF };
  }
  const gated: SendEmailInput = gate.cc.length === (input.cc?.length ?? 0) ? input : { ...input, cc: gate.cc };
  // Firm quiet hours (Q10): an automatic, non-urgent notice waits for the 9 AM digest.
  if (await holdForQuietHours(gated)) {
    console.log('[email] quiet hours, held for the 9 AM digest', { purpose: input.purpose ?? null, subject: input.subject });
    return { ok: true, held: true };
  }
  const provider = resolveEmailProvider();
  if (provider === 'ses') return sendViaSes(gated);
  return sendViaResend(gated);
}

const list = (v: string | string[] | undefined) => (Array.isArray(v) ? v : v ? [v] : []);

/**
 * Quiet hours (owner answer Q10): between 8 PM and 8 AM India time, a mail whose purpose is an
 * automatic notification (`isHoldableEmailPurpose`) and that is not urgent (its item is not due
 * today) is not sent. One hold per To and Cc address is written, and the 9 AM morning digest
 * lists it. True when the mail was held. If the hold cannot be written, the mail is sent as
 * before: email is the system of record and must not be lost.
 */
async function holdForQuietHours(input: SendEmailInput, now: Date = new Date()): Promise<boolean> {
  const { isHoldableEmailPurpose, shouldHoldForQuietHours, holdSummary } = await import('@/lib/notifications/quiet-hours');
  if (!isHoldableEmailPurpose(input.purpose)) return false;
  if (!shouldHoldForQuietHours({ now, dueDate: input.dueDate })) return false;
  const addresses = [...list(input.to), ...(input.cc ?? [])].map((a) => extractEmailAddress(a)).filter(Boolean);
  if (addresses.length === 0) return false;
  try {
    const { systemRecordNotificationHolds } = await import('@/db/repositories/notification-holds');
    const written = await systemRecordNotificationHolds(
      addresses.map((toAddress) => ({
        toAddress,
        channel: 'email' as const,
        purpose: input.purpose ?? 'email',
        title: input.subject,
        summary: holdSummary(input.text),
        heldAt: now,
      })),
    );
    return written > 0;
  } catch (err) {
    console.warn('[email] could not hold for quiet hours; sending now', err instanceof Error ? err.message : err);
    return false;
  }
}

/**
 * Demo logins (src/lib/demo-logins.ts): a mail that names a demo mailbox anywhere (to, cc,
 * reply-to, from), or that a demo person's request started, is written to the log only. The
 * demo mailboxes do not exist, and a bounce hurts the SES sender reputation.
 */
export async function demoEmailReason(input: Pick<SendEmailInput, 'to' | 'cc' | 'replyTo' | 'from'>): Promise<string | null> {
  const all = [...list(input.to), ...(input.cc ?? []), ...list(input.replyTo), ...list(input.from)];
  if (all.some(isDemoEmail)) return 'demo mailbox';
  if (await isDemoRequest()) return 'demo login';
  return null;
}

/**
 * Keep a refused mail for 30 days so the developer console can retry it (P-321). Only
 * failures are kept. A failure to keep it is logged and never changes the send's result.
 */
async function keepFailedEmail(input: SendEmailInput, result: SendEmailResult): Promise<void> {
  try {
    const { systemRecordFailedEmail } = await import('@/db/repositories/failed-emails');
    await systemRecordFailedEmail({
      to: list(input.to),
      cc: input.cc ?? [],
      replyTo: list(input.replyTo),
      from: input.from ?? null,
      subject: input.subject,
      templateKey: input.purpose ?? null,
      html: input.html,
      text: input.text,
      hadAttachments: Boolean(input.attachments?.length),
      error: result.error ?? null,
    });
  } catch (err) {
    console.warn('[email] could not keep the failed mail', err instanceof Error ? err.message : err);
  }
}

