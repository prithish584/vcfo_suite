import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getShareLink, managedBook, resolveReport } from '@/db/repositories/mis';
import { buildMisEmail, misEmailLinks } from '@/lib/mis/email';
import { misEmailEditsSchema } from '@/lib/mis/email-template';
import { parseCharts, parseViews } from '@/lib/mis/views';
import { body, denied, guardMis, misError, month, uuid, type RouteContext } from '../../../../_respond';

const schema = z.object({
  versionId: uuid.optional(),
  month: month.optional(),
  message: z.string().max(4000).optional(),
  views: z.string().max(200).optional(),
  charts: z.string().max(200).optional(),
  /** Whether the PDF or the Excel report is ticked; the footer names "the attached files" only then. */
  attached: z.boolean().default(true),
  /** What the sender changed in the Edit email tab (`src/lib/mis/email-template.ts`). */
  edits: misEmailEditsSchema.optional(),
});

/**
 * POST /api/mis/books/:id/send/preview — the email as the Send dialog shows it before sending:
 * { subject, html }. The body is { versionId, message?, views?, charts?, attached?, edits? }. The HTML is the
 * one the send builds (`buildMisEmail`, design B). It is a POST only so the message travels in the
 * body; nothing is stored, nothing is drawn, and no share link is made here: a month without one
 * previews its buttons against the app's own address, and the send makes the link. Only the book's
 * manager or an admin may ask.
 */
export async function POST(request: Request, context: RouteContext) {
  const guard = await guardMis();
  if (guard.ok === false) return denied(guard);
  const { id } = await context.params;
  try {
    const input = await body(request, schema);
    await managedBook(guard.ctx, id);
    if (!input.versionId && !input.month) return NextResponse.json({ error: 'version_required' }, { status: 400 });
    const snapshot = (await resolveReport(guard.ctx, id, { versionId: input.versionId, month: input.month })).snapshot;
    const link = await getShareLink(guard.ctx, id, snapshot.month);
    const links = misEmailLinks(link?.token ?? 'preview', parseViews(input.views), parseCharts(input.charts));
    const built = buildMisEmail(snapshot, { message: input.message, links, attached: input.attached, edits: input.edits });
    return NextResponse.json({ subject: built.subject, html: built.html }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return misError(e);
  }
}
