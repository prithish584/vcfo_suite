import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getShareLink, getVersion, managedBook } from '@/db/repositories/mis';
import { misEmailLinks } from '@/lib/mis/email';
import { composeMisEmail, misDashboardPicture } from '@/lib/mis/send';
import { chartsParam, parseCharts, parseViews, viewsParam } from '@/lib/mis/views';
import { body, denied, guardMis, misError, uuid, type RouteContext } from '../../../../_respond';

const schema = z.object({
  versionId: uuid,
  message: z.string().max(4000).optional(),
  greetingName: z.string().max(120).optional(),
  views: z.string().max(200).optional(),
  charts: z.string().max(200).optional(),
});

/**
 * A published version never changes, so its picture in one set of views is drawn once and kept for
 * the next keystrokes in the dialog. Only the last few are kept.
 */
const PICTURES = new Map<string, Promise<Buffer | null>>();
const KEEP = 6;

function picture(key: string, draw: () => Promise<Buffer | null>): Promise<Buffer | null> {
  const kept = PICTURES.get(key);
  if (kept) return kept;
  const drawn = draw().catch(() => null);
  PICTURES.set(key, drawn);
  // A picture that could not be drawn is tried again next time.
  void drawn.then((png) => (png ? null : PICTURES.delete(key)));
  for (const old of PICTURES.keys()) {
    if (PICTURES.size <= KEEP) break;
    PICTURES.delete(old);
  }
  return drawn;
}

/**
 * POST /api/mis/books/:id/send/preview — the email as the Send dialog shows it before sending:
 * { subject, html, hasPicture }. The body is { versionId, message?, greetingName?, views?, charts? }.
 * The HTML is the one the send builds, with the dashboard picture as a data URI in place of the
 * inline attachment. It is a POST only so the message travels in the body; nothing is stored, and
 * no share link is made here: a month without one previews its buttons against the app's own
 * address, and the send makes the link. Only the book's manager or an admin may ask.
 */
export async function POST(request: Request, context: RouteContext) {
  const guard = await guardMis();
  if (guard.ok === false) return denied(guard);
  const { id } = await context.params;
  try {
    const input = await body(request, schema);
    await managedBook(guard.ctx, id);
    const version = await getVersion(guard.ctx, input.versionId);
    if (version.bookId !== id) return NextResponse.json({ error: 'version_required' }, { status: 400 });
    const snapshot = version.snapshot;
    const views = parseViews(input.views);
    const charts = parseCharts(input.charts);
    const versionSeq = version.seq ?? null;
    const link = await getShareLink(guard.ctx, id, snapshot.month);
    const png = await picture(`${version.id}|${viewsParam(views)}|${chartsParam(charts)}`, async () => (await misDashboardPicture(snapshot, { views, charts, versionSeq })).png);
    const built = composeMisEmail(
      snapshot,
      {
        senderName: guard.ctx.name || guard.ctx.email,
        message: input.message,
        greetingName: input.greetingName?.trim() || null,
        links: misEmailLinks(link?.token ?? 'preview', views, charts),
        views,
        charts,
        versionSeq,
      },
      png ? `data:image/png;base64,${png.toString('base64')}` : null,
    );
    return NextResponse.json({ subject: built.subject, html: built.html, hasPicture: Boolean(png) }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return misError(e);
  }
}
