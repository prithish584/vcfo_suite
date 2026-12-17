import 'server-only';

import { systemFirmSupportEmail } from '@/db/repositories/demo-requests';
import { sendEmail } from '@/lib/email/send-email';
import { extractEmailAddress, quoteFromHeader, resolveFromEmail } from '@/lib/email/send-email-shared';
import { siteUrl } from '@/lib/site-url';
import { demoNoticeAddresses, type CleanDemoRequest } from './demo-request';
import { DEMO_CONFIRM_REPLY_TO_DEFAULT, demoConfirmationEmail, demoIcs, demoNoticeEmail } from './demo-request-emails';

/**
 * Sends the Book a demo emails for one request (17 Dec 2026). Used by the public form route, the
 * public booking-link route and the Growth slot route.
 *
 * - The firm notice goes to every `DEMO_REQUEST_TO` address (comma separated), else the firm
 *   settings support email, else it is skipped with a log. Reply-To is the person who asked.
 *   With a time, it carries the `.ics` invite (a cancelled time sends none).
 * - The thank-you goes to the person who asked, only for a new request (`event: 'new'`), From
 *   "Team VCFO Suite" on the verified address. Reply-To is `DEMO_CONFIRM_REPLY_TO`, else
 *   info@vcfosuite.com. It carries no invite: the firm approves the request and sends the demo
 *   details itself, so a moved or cleared time sends the person nothing.
 *
 * Both use a `demo_request.*` purpose, which the client messages gate always lets through
 * (`src/lib/notify/outbound-gate.ts`). A failed email is logged and never thrown, because the
 * request is already stored and shows on Growth.
 */

async function noticeAddresses(): Promise<string[]> {
  const fromEnv = demoNoticeAddresses(process.env.DEMO_REQUEST_TO);
  if (fromEnv.length) return fromEnv;
  const support = await systemFirmSupportEmail();
  return support ? [support] : [];
}

/** "Team VCFO Suite <noreply@…>" on the verified From address, or the default From when none is set. */
function teamFrom(): string | undefined {
  const base = resolveFromEmail();
  if (!base) return undefined;
  return quoteFromHeader(`Team VCFO Suite <${extractEmailAddress(base)}>`);
}

function warn(what: string) {
  return (res: { ok: boolean; skipped?: boolean; error?: string }) => {
    if (!res.ok && !res.skipped) console.warn(`[demo-request] ${what} failed`, res.error);
  };
}

export async function sendDemoRequestEmails(input: {
  id: string;
  row: CleanDemoRequest;
  slotStart: string | null;
  /** What happened. Only `new` sends the person a thank-you. */
  event: 'new' | 'moved' | 'cancelled';
  /** The firm already knows (it changed the slot on Growth itself), so skip the notice. */
  notifyFirm: boolean;
  /** The slot that was cleared. Kept for callers; the person is no longer emailed about it. */
  previousSlot?: string | null;
}): Promise<void> {
  const base = siteUrl();
  const sends: Array<Promise<void>> = [];

  if (input.notifyFirm) {
    const to = await noticeAddresses();
    if (to.length === 0) {
      console.log('[demo-request] no DEMO_REQUEST_TO or firm support email, so no notice was sent');
    } else {
      const mail = demoNoticeEmail(input.row, { baseUrl: base, slotStart: input.slotStart, moved: input.event === 'moved' });
      const invite = input.slotStart ? demoIcs(input.id, input.row, input.slotStart) : null;
      sends.push(
        sendEmail({ to, replyTo: input.row.email, ...mail, attachments: invite ? [invite] : undefined, purpose: 'demo_request.notice' }).then(warn('notice')),
      );
    }
  }

  if (input.event === 'new') {
    const replyTo = process.env.DEMO_CONFIRM_REPLY_TO?.trim() || DEMO_CONFIRM_REPLY_TO_DEFAULT;
    const thanks = demoConfirmationEmail(input.row, { slotStart: input.slotStart, replyTo, baseUrl: base });
    sends.push(
      sendEmail({ to: input.row.email, from: teamFrom(), replyTo, ...thanks, purpose: 'demo_request.confirmation' }).then(warn('confirmation')),
    );
  }
  await Promise.allSettled(sends);
}
