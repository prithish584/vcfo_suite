import 'server-only';

import { finishMisSend } from '@/db/repositories/mis';
import { sendMailViaOutlook } from '@/db/repositories/outlook-connections';
import type { AuthContext } from '@/auth/guards';
import type { GraphFileAttachment } from '@/lib/outlook/oauth';
import { buildMisEmail, type MisEmailLinks } from './email';
import type { MisEmailEdits } from './email-template';
import type { EmailRecipient, MisSnapshot } from './model';
import { misReportPdf, reportPdfFileName } from './report/pdf';
import { misReportWorkbook, reportFileName } from './report/workbook';
import type { MisCharts, MisViews } from './views';

/**
 * MIS — sends one email from the sender's own Outlook after the route has answered (PLAN section 6).
 * The route has already checked the version, the addresses and the Outlook link, found the month's
 * share link and logged the send as `sending`. This draws the PDF and the Excel report when they are
 * attached, builds the email (design B, `email.ts`), sends, and records how it ended. A failure is
 * recorded on the send, never thrown into the response.
 */

export const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** What the email is drawn from: the sender's words and the dashboard as their screen shows it (the attached files follow it). */
export type MisEmailDraft = {
  message?: string;
  /** The sender's changes to the email (Edit email tab), or null for the default email. */
  edits?: MisEmailEdits | null;
  /** Null when the month has no share link: the email then has no buttons. */
  links: MisEmailLinks | null;
  views: MisViews;
  charts: Partial<MisCharts>;
  versionSeq: number | null;
};

export type MisMail = MisEmailDraft & { to: EmailRecipient[]; cc: EmailRecipient[]; bcc: EmailRecipient[]; subject: string; attachPdf: boolean; attachExcel: boolean };

const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');

export async function deliverMisSend(ctx: AuthContext, sendId: string, snapshot: MisSnapshot, mail: MisMail): Promise<void> {
  try {
    const built = buildMisEmail(snapshot, { message: mail.message, links: mail.links, attached: mail.attachPdf || mail.attachExcel, edits: mail.edits });
    const attachments: GraphFileAttachment[] = [];
    if (mail.attachPdf) {
      const pdf = await misReportPdf(snapshot, { views: mail.views, charts: mail.charts, versionSeq: mail.versionSeq }).catch((error: unknown) => {
        console.warn('[mis] the PDF report could not be drawn', error instanceof Error ? error.message.slice(0, 200) : error);
        throw new Error('The PDF report could not be made.');
      });
      attachments.push({ name: reportPdfFileName(snapshot), contentType: 'application/pdf', contentBase64: base64(pdf) });
    }
    // The designed report without the Salary detail sheet: per-person pay is only in a manager's own download.
    if (mail.attachExcel)
      attachments.push({ name: reportFileName(snapshot), contentType: XLSX_TYPE, contentBase64: base64(await misReportWorkbook(snapshot, { views: mail.views, charts: mail.charts })) });
    await sendMailViaOutlook(ctx, {
      to: mail.to.map((r) => r.email),
      cc: mail.cc.map((r) => r.email),
      bcc: mail.bcc.map((r) => r.email),
      subject: mail.subject,
      html: built.html,
      text: built.text,
      attachments: attachments.length ? attachments : undefined,
      purpose: 'mis.send',
    });
    await finishMisSend(sendId, { status: 'sent' });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'send_failed';
    console.error('[mis] send failed', message);
    await finishMisSend(sendId, { status: 'failed', error: message }).catch((inner) => console.error('[mis] send outcome not recorded', inner));
  }
}
