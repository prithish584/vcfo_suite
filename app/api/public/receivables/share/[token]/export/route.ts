import { NextResponse } from 'next/server';
import { optionalViewer } from '@/auth/guards';
import { systemOpenShareLink } from '@/db/repositories/receivables';
import { clientIp, createRateLimiter } from '@/lib/growth/demo-request';
import { badFormat, parseDownloadFormat, receivablesDownload } from '@/lib/receivables/export-response';
import { externalOffResponse } from '@/lib/receivables/external';

/**
 * GET /api/public/receivables/share/:token/export — the rows of a shared view as Excel (default) or PDF (`?format=pdf`).
 * Public on purpose, like the page: the token plus the link's visibility rule is the authority,
 * checked against the session when there is one (`systemOpenShareLink`). A link that hides the
 * download, or that this viewer may not open, gets the same 404 as an unknown token, and a
 * download does not count as a view.
 */
const limiter = createRateLimiter({ limit: 30, windowMs: 10 * 60_000 });

const NOT_FOUND = () => NextResponse.json({ error: 'not_found' }, { status: 404, headers: { 'Cache-Control': 'no-store' } });

export async function GET(request: Request, context: { params: Promise<{ token: string }> }) {
  // Receivables v2: partner-facing, off unless RECEIVABLES_EXTERNAL=on.
  const off = externalOffResponse();
  if (off) return off;
  if (!limiter.take(clientIp(request.headers))) {
    return NextResponse.json({ error: 'Too many downloads. Try again in a few minutes.' }, { status: 429 });
  }
  const format = parseDownloadFormat(new URL(request.url).searchParams.get('format'));
  if (!format) return badFormat();
  const { token } = await context.params;
  const viewer = await optionalViewer();
  const out = await systemOpenShareLink(token, viewer, { log: false });
  if (out.status !== 'ok' || !out.view.link.allowDownload) return NOT_FOUND();
  const { view } = out;
  return receivablesDownload(
    format,
    { rows: view.rows, today: view.today, clientOrgName: view.clientOrgName, view: view.link.name },
    { 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex, nofollow' },
  );
}
