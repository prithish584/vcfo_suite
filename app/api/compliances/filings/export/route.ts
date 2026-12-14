import { NextResponse } from 'next/server';
import { requireAnyRole } from '@/auth/guards';
import { parseReportFormat, reportRequestSchema } from '@/lib/compliance/filing-report/filing-report';
import { buildReportFile, reportResponse } from '@/lib/compliance/filing-report/filing-report-files';

/** The page sends at most this many bytes of rows (5000 rows of the longest fields stay well under it). */
const MAX_BODY_BYTES = 4_000_000;

/**
 * POST /api/compliances/filings/export?format=pdf|xlsx|csv — the staff Filings page export.
 *
 * The page builds its list from several sources (the register, done tasks, the side-table facts,
 * the filters on screen), so it sends the rows it shows and this route only lays them out:
 * Filing Status Report as PDF or Excel, or the raw CSV. The rows are validated and capped; the
 * route reads nothing from the database, so what a person exports is what they already see.
 * Staff only, the same roles as the Filings page.
 */
export async function POST(request: Request) {
  const guard = await requireAnyRole('super_admin', 'admin', 'manager', 'intern');
  if (guard.ok === false) return NextResponse.json({ error: guard.error }, { status: guard.status });
  const format = parseReportFormat(new URL(request.url).searchParams.get('format'));
  if (!format) return NextResponse.json({ error: 'invalid_format' }, { status: 400 });
  // The content-length header can be missing or wrong, so the cap is checked on the bytes actually read.
  const text = await request.text();
  if (Buffer.byteLength(text) > MAX_BODY_BYTES) return NextResponse.json({ error: 'too_large' }, { status: 413 });
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return NextResponse.json({ error: 'invalid_request' }, { status: 400 });
  }
  const body = reportRequestSchema.safeParse(json);
  if (!body.success) return NextResponse.json({ error: 'invalid_request' }, { status: 400 });
  const { rows, filters, fyLabel, fileKey, ranges, otherYears } = body.data;
  if (otherYears.reduce((n, y) => n + y.rows.length, rows.length) > 5000) return NextResponse.json({ error: 'too_large' }, { status: 413 });
  try {
    return reportResponse(await buildReportFile(format, rows, { filters, fyLabel, ranges, otherYears }, fileKey));
  } catch (e) {
    console.error('[filings export] failed', e instanceof Error ? e.message : e);
    return NextResponse.json({ error: 'server_error' }, { status: 500 });
  }
}
