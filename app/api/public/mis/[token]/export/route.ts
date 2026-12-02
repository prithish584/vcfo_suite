import { NextResponse } from 'next/server';
import { systemOpenShareLink } from '@/db/repositories/mis';
import { misReportPdf, reportPdfFileName } from '@/lib/mis/report/pdf';
import { misReportWorkbook, reportFileName } from '@/lib/mis/report/workbook';
import { XLSX_TYPE } from '@/lib/mis/send';
import { parseCharts, parseViews } from '@/lib/mis/views';

/**
 * GET /api/public/mis/:token/export?kind=pdf|report&views=…&charts=… — the PDF or Excel of a shared
 * month (the link is the permission; no sign-in). Built from the month's latest published version
 * in the views the visitor chose on the shared page. Never holds per-person pay: no salary split
 * is passed. An unknown, revoked or expired link is 404.
 */
export async function GET(request: Request, context: { params: Promise<{ token: string }> }) {
  const { token } = await context.params;
  const shared = await systemOpenShareLink(token);
  if (!shared) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  const q = new URL(request.url).searchParams;
  const opts = { views: parseViews(q.get('views')), charts: parseCharts(q.get('charts')) };
  const pdf = q.get('kind') === 'pdf';
  const bytes = pdf ? await misReportPdf(shared.snapshot, { ...opts, versionSeq: shared.seq }) : await misReportWorkbook(shared.snapshot, opts);
  const name = pdf ? reportPdfFileName(shared.snapshot) : reportFileName(shared.snapshot);
  return new NextResponse(Buffer.from(bytes), {
    headers: {
      'Content-Type': pdf ? 'application/pdf' : XLSX_TYPE,
      'Content-Disposition': `attachment; filename="${name.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '')}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
    },
  });
}
