import 'server-only';

import { finishMisSend } from '@/db/repositories/mis';
import { sendMailViaOutlook } from '@/db/repositories/outlook-connections';
import type { AuthContext } from '@/auth/guards';
import { monthLabel } from './format';
import type { EmailRecipient, MisSnapshot } from './model';
import { misPackWorkbook } from './xlsx';

/**
 * MIS — sends one email from the sender's own Outlook after the route has answered (PLAN section 6,
 * wireframes 6 and 7). The route has already checked the version, the addresses and the Outlook
 * link and logged the send as `sending`; this builds the attachment, sends, and records how it
 * ended. A failure is recorded on the send, never thrown into the response.
 */

export const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export function packFileName(s: MisSnapshot): string {
  return `MIS ${s.orgName.replace(/[\\/:*?"<>|]+/g, ' ').trim()} ${monthLabel(s.month)}.xlsx`;
}

export type MisMail = { to: EmailRecipient[]; cc: EmailRecipient[]; bcc: EmailRecipient[]; subject: string; html: string; text: string; attachPack: boolean };

export async function deliverMisSend(ctx: AuthContext, sendId: string, snapshot: MisSnapshot, mail: MisMail): Promise<void> {
  try {
    const attachments = mail.attachPack ? [{ name: packFileName(snapshot), contentType: XLSX_TYPE, contentBase64: Buffer.from(await misPackWorkbook(snapshot)).toString('base64') }] : undefined;
    await sendMailViaOutlook(ctx, {
      to: mail.to.map((r) => r.email),
      cc: mail.cc.map((r) => r.email),
      bcc: mail.bcc.map((r) => r.email),
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
      attachments,
    });
    await finishMisSend(sendId, { status: 'sent' });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'send_failed';
    console.error('[mis] send failed', message);
    await finishMisSend(sendId, { status: 'failed', error: message }).catch((inner) => console.error('[mis] send outcome not recorded', inner));
  }
}
