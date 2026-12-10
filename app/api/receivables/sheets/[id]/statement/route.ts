import { NextResponse } from 'next/server';
import { sheetStatement } from '@/db/repositories/receivables';
import { todayIst } from '@/lib/receivables/dates';
import { badFormat, parseDownloadFormat, statementDownload } from '@/lib/receivables/export-response';
import { parseStatementQuery } from '@/lib/receivables/statement';
import { denied, guardReceivables, receivablesError, type RouteContext } from '../../../_respond';

/**
 * GET /api/receivables/sheets/:id/statement?client=&from=&to=[&format=xlsx|pdf] — a statement of
 * account (Phase 10) from the sheet's live invoices: JSON by default, Excel with `format=xlsx` or PDF with `format=pdf`.
 * Only the sheet's manager and the firm-wide admins get it (`scopedSheet` in the repository).
 */
export async function GET(request: Request, context: RouteContext) {
  const guard = await guardReceivables();
  if (guard.ok === false) return denied(guard);
  const { id } = await context.params;
  const url = new URL(request.url);
  const parsed = parseStatementQuery(url.searchParams, todayIst());
  if (parsed.ok === false) return NextResponse.json({ error: parsed.error }, { status: 400 });
  const rawFormat = url.searchParams.get('format');
  const format = rawFormat ? parseDownloadFormat(rawFormat) : null;
  if (rawFormat && !format) return badFormat();
  try {
    const { clientOrgName, statement } = await sheetStatement(guard.ctx, id, parsed.query);
    if (!format) return NextResponse.json({ clientOrgName, statement }, { headers: { 'Cache-Control': 'no-store' } });
    return await statementDownload(format, statement, clientOrgName);
  } catch (e) {
    return receivablesError(e);
  }
}
