import { NextResponse } from 'next/server';
import { requirePartner } from '@/auth/guards';
import { partnerStatement } from '@/db/repositories/receivables';
import { todayIst } from '@/lib/receivables/dates';
import { badFormat, parseDownloadFormat, statementDownload } from '@/lib/receivables/export-response';
import { parseStatementQuery } from '@/lib/receivables/statement';
import { denied, receivablesError } from '../../_respond';
import { externalOffResponse } from '@/lib/receivables/external';

/**
 * GET /api/receivables/partner/statement?client=&from=&to=[&format=xlsx|pdf] — the signed-in client
 * partner's statement of account (Phase 10), from their own rows of the latest published
 * version only. JSON by default, Excel with `format=xlsx` or PDF with `format=pdf`.
 */
export async function GET(request: Request) {
  // Receivables v2: partner-facing, off unless RECEIVABLES_EXTERNAL=on.
  const off = externalOffResponse();
  if (off) return off;
  const guard = await requirePartner();
  if (guard.ok === false) return denied(guard);
  const url = new URL(request.url);
  const parsed = parseStatementQuery(url.searchParams, todayIst());
  if (parsed.ok === false) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const rawFormat = url.searchParams.get('format');
  const format = rawFormat ? parseDownloadFormat(rawFormat) : null;
  if (rawFormat && !format) return badFormat();
  try {
    const { clientOrgName, statement } = await partnerStatement(guard.ctx, parsed.query);
    if (!format) return NextResponse.json({ clientOrgName, statement }, { headers: { 'Cache-Control': 'no-store' } });
    return await statementDownload(format, statement, clientOrgName);
  } catch (e) {
    return receivablesError(e);
  }
}
