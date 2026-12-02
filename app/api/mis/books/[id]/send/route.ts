import { after, NextResponse } from 'next/server';
import { z } from 'zod';
import { assertOutlookReady } from '@/db/repositories/outlook-connections';
import { cleanMisRecipients, createShareLink, getMisSendStatus, getShareLink, getVersion, managedBook, recordMisSend } from '@/db/repositories/mis';
import { misEmailLinks, misEmailSubject, misGreetingName } from '@/lib/mis/email';
import { deliverMisSend } from '@/lib/mis/send';
import { parseCharts, parseViews } from '@/lib/mis/views';
import { outlookErrorCode } from '@/lib/receivables/summary-send';
import { body, denied, guardMis, misError, uuid, type RouteContext } from '../../../_respond';

const person = z.object({ email: z.string().max(200), name: z.string().max(120).optional() });
const schema = z.object({
  versionId: uuid,
  to: z.array(person).max(50),
  cc: z.array(person).max(50).default([]),
  bcc: z.array(person).max(50).default([]),
  subject: z.string().max(250).optional(),
  message: z.string().max(4000).optional(),
  views: z.string().max(200).optional(),
  charts: z.string().max(200).optional(),
  attachPdf: z.boolean().default(true),
  attachExcel: z.boolean().default(true),
});

/**
 * POST /api/mis/books/:id/send — emails a published version from the sender's own Outlook: the
 * dashboard picture in the body, and the PDF and the Excel report attached unless `attachPdf` or
 * `attachExcel` is false. `views` and `charts` (`src/lib/mis/views.ts`) are how the sender's
 * dashboard draws each section; the picture and both files follow them. Only the book's manager or
 * an admin sends. Everything that can fail fast is checked first (addresses, the version, the
 * Outlook link: 409 outlook_not_connected or outlook_reconnect). The month's share link is reused,
 * or made when there is none, for the "Open interactive MIS" button. The send is logged as
 * `sending`, the route answers 202 { sendId }, and the files, the picture and the Graph call run
 * after the response. GET ?send=<sendId> is how the dialog learns the outcome.
 */
export async function POST(request: Request, context: RouteContext) {
  const guard = await guardMis();
  if (guard.ok === false) return denied(guard);
  const { id } = await context.params;
  try {
    const input = await body(request, schema);
    // Editors are refused before anything else is checked: only the manager or an admin sends.
    await managedBook(guard.ctx, id);
    const recipients = cleanMisRecipients({ to: input.to, cc: input.cc, bcc: input.bcc });
    const version = await getVersion(guard.ctx, input.versionId);
    if (version.bookId !== id) return NextResponse.json({ error: 'version_required' }, { status: 400 });
    const snapshot = version.snapshot;
    const subject = input.subject?.trim() || misEmailSubject(snapshot);
    const { msEmail } = await assertOutlookReady(guard.ctx);
    const ctx = guard.ctx;
    const link = (await getShareLink(ctx, id, snapshot.month)) ?? (await createShareLink(ctx, id, snapshot.month));
    const views = parseViews(input.views);
    const charts = parseCharts(input.charts);
    const send = await recordMisSend(ctx, id, { versionId: version.id, subject, ...recipients });
    after(() =>
      deliverMisSend(ctx, send.id, snapshot, {
        ...recipients,
        subject,
        message: input.message,
        senderName: ctx.name || ctx.email,
        greetingName: misGreetingName(recipients.to),
        links: misEmailLinks(link.token, views, charts),
        views,
        charts,
        versionSeq: version.seq ?? null,
        attachPdf: input.attachPdf,
        attachExcel: input.attachExcel,
      }),
    );
    return NextResponse.json({ ok: true, sendId: send.id, from: msEmail }, { status: 202 });
  } catch (e) {
    const code = outlookErrorCode(e);
    if (code) return NextResponse.json({ error: code }, { status: 409 });
    return misError(e);
  }
}

export async function GET(request: Request, context: RouteContext) {
  const guard = await guardMis();
  if (guard.ok === false) return denied(guard);
  await context.params;
  try {
    return NextResponse.json(await getMisSendStatus(guard.ctx, new URL(request.url).searchParams.get('send') ?? ''));
  } catch (e) {
    return misError(e);
  }
}
