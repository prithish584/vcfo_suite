import { requirePartner } from '@/auth/guards';
import { partnerExportRows } from '@/db/repositories/receivables';
import { todayIst } from '@/lib/receivables/dates';
import { badFormat, parseDownloadFormat, receivablesDownload } from '@/lib/receivables/export-response';
import { denied, receivablesError } from '../../_respond';
import { externalOffResponse } from '@/lib/receivables/external';

/** GET /api/receivables/partner/export[?format=pdf] — the partner's own invoices of the latest published version, as Excel (default) or PDF. */
export async function GET(request: Request) {
  // Receivables v2: partner-facing, off unless RECEIVABLES_EXTERNAL=on.
  const off = externalOffResponse();
  if (off) return off;
  const guard = await requirePartner();
  if (guard.ok === false) return denied(guard);
  const format = parseDownloadFormat(new URL(request.url).searchParams.get('format'));
  if (!format) return badFormat();
  try {
    const { clientOrgName, rows } = await partnerExportRows(guard.ctx);
    return await receivablesDownload(format, { rows, today: todayIst(), clientOrgName });
  } catch (e) {
    return receivablesError(e);
  }
}
