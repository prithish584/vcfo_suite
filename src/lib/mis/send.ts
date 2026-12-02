import 'server-only';

import { finishMisSend } from '@/db/repositories/mis';
import { sendMailViaOutlook } from '@/db/repositories/outlook-connections';
import type { AuthContext } from '@/auth/guards';
import type { GraphFileAttachment } from '@/lib/outlook/oauth';
import { buildMisEmail, MIS_EMAIL_IMAGE_CID, type BuiltMisEmail, type MisEmailLinks } from './email';
import type { EmailRecipient, MisSnapshot } from './model';
import { pdfFirstPagePng } from './report/page-image';
import { misReportPdf, reportPdfFileName } from './report/pdf';
import { misReportWorkbook, reportFileName } from './report/workbook';
import type { MisCharts, MisViews } from './views';

/**
 * MIS — sends one email from the sender's own Outlook after the route has answered (PLAN section 6).
 * The route has already checked the version, the addresses and the Outlook link, found the month's
 * share link and logged the send as `sending`. This draws the PDF, turns its first page into the
 * picture in the body, builds the Excel report, sends, and records how it ended. A failure is
 * recorded on the send, never thrown into the response.
 */

export const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** What the email is drawn from: the sender's words and the dashboard as their screen shows it. */
export type MisEmailDraft = {
  senderName: string;
  message?: string;
  greetingName: string | null;
  /** Null when the month has no share link: the email then has no buttons. */
  links: MisEmailLinks | null;
  views: MisViews;
  charts: Partial<MisCharts>;
  versionSeq: number | null;
};

export type MisMail = MisEmailDraft & { to: EmailRecipient[]; cc: EmailRecipient[]; bcc: EmailRecipient[]; subject: string; attachPdf: boolean; attachExcel: boolean };

/**
 * The PDF report and the picture of its first page. Both are null when the PDF cannot be drawn, and
 * the picture alone is null when the page cannot be turned into an image; the email is then built
 * without the picture.
 */
export async function misDashboardPicture(snapshot: MisSnapshot, draft: Pick<MisEmailDraft, 'views' | 'charts' | 'versionSeq'>): Promise<{ pdf: Uint8Array | null; png: Buffer | null }> {
  let pdf: Uint8Array;
  try {
    pdf = await misReportPdf(snapshot, { views: draft.views, charts: draft.charts, versionSeq: draft.versionSeq });
  } catch (error) {
    console.warn('[mis] the PDF report could not be drawn', error instanceof Error ? error.message.slice(0, 200) : error);
    return { pdf: null, png: null };
  }
  return { pdf, png: await pdfFirstPagePng(pdf) };
}

/** The email as it is sent (`imageSrc` is the inline picture's `cid:`) or as the dialog previews it (a data URI). */
export function composeMisEmail(snapshot: MisSnapshot, draft: MisEmailDraft, imageSrc: string | null): BuiltMisEmail {
  return buildMisEmail(snapshot, { senderName: draft.senderName, message: draft.message, greetingName: draft.greetingName, links: draft.links, imageSrc });
}

const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');

export async function deliverMisSend(ctx: AuthContext, sendId: string, snapshot: MisSnapshot, mail: MisMail): Promise<void> {
  try {
    const { pdf, png } = await misDashboardPicture(snapshot, mail);
    if (mail.attachPdf && !pdf) throw new Error('The PDF report could not be made.');
    const built = composeMisEmail(snapshot, mail, png ? `cid:${MIS_EMAIL_IMAGE_CID}` : null);
    const attachments: GraphFileAttachment[] = [];
    if (png) attachments.push({ name: 'mis-dashboard.png', contentType: 'image/png', contentBase64: png.toString('base64'), contentId: MIS_EMAIL_IMAGE_CID });
    if (mail.attachPdf && pdf) attachments.push({ name: reportPdfFileName(snapshot), contentType: 'application/pdf', contentBase64: base64(pdf) });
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
    });
    await finishMisSend(sendId, { status: 'sent' });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'send_failed';
    console.error('[mis] send failed', message);
    await finishMisSend(sendId, { status: 'failed', error: message }).catch((inner) => console.error('[mis] send outcome not recorded', inner));
  }
}
