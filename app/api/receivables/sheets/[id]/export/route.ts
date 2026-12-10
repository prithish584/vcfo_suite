import { todayIst } from '@/lib/receivables/dates';
import { badFormat, parseDownloadFormat, receivablesDownload } from '@/lib/receivables/export-response';
import { getSummarySource } from '@/db/repositories/receivables';
import { denied, guardReceivables, receivablesError, type RouteContext } from '../../../_respond';

/** GET /api/receivables/sheets/:id/export[?format=pdf] — the published version as Excel (default) or PDF, for the manager's Share. */
export async function GET(request: Request, context: RouteContext) {
  const guard = await guardReceivables();
  if (guard.ok === false) return denied(guard);
  const { id } = await context.params;
  const format = parseDownloadFormat(new URL(request.url).searchParams.get('format'));
  if (!format) return badFormat();
  try {
    const src = await getSummarySource(guard.ctx, id);
    return await receivablesDownload(format, { rows: src.version.snapshot, today: todayIst(), clientOrgName: src.sheet.clientOrgName });
  } catch (e) {
    return receivablesError(e);
  }
}
