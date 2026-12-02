import { NextResponse } from 'next/server';
import { getDraftMonth, getVersion, ratesNeededFor, systemUsdRates } from '@/db/repositories/mis';
import { snapshotInUsd } from '@/lib/mis/currency';
import { monthLabel } from '@/lib/mis/format';
import { misReportPdf, reportPdfFileName } from '@/lib/mis/report/pdf';
import { misReportWorkbook, reportFileName } from '@/lib/mis/report/workbook';
import { XLSX_TYPE } from '@/lib/mis/send';
import { parseCharts, parseViews } from '@/lib/mis/views';
import { salariesWorkbook } from '@/lib/mis/xlsx';
import { denied, guardMis, misError, month, type RouteContext } from '../../../_respond';

function attachment(bytes: Uint8Array, fileName: string, type: string) {
  const ascii = fileName.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '');
  return new NextResponse(Buffer.from(bytes), {
    headers: {
      'Content-Type': type,
      'Content-Disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      'Cache-Control': 'no-store',
    },
  });
}

const xlsx = (bytes: Uint8Array, fileName: string) => attachment(bytes, fileName, XLSX_TYPE);

/**
 * GET /api/mis/books/:id/export?kind=report&version=<id>&views=<views> — the Excel report of a
 * published version (`src/lib/mis/report/workbook.ts`). The book's manager or an admin also gets
 * the Salary detail sheet; anyone else who can read the book gets the report without it.
 * `kind=pack` is the old name.
 * GET /api/mis/books/:id/export?kind=pdf&version=<id>&views=<views> — the same version as a PDF
 * (`src/lib/mis/report/pdf.tsx`). Anyone who can read the version gets it; it never holds per-person
 * pay, so it is the same file for every reader.
 * `views` ("org:line,clients:bar,lines:donut", `src/lib/mis/views.ts`) is how the viewer's dashboard
 * draws each section; both files draw their charts the same way. Missing or unknown parts keep the
 * defaults.
 * `charts` ("org:bar,clients:donut") is each section's chart type, and `currency=USD` turns the
 * version into US dollars at the month's rates (src/lib/mis/currency.ts); a month with no rate stays
 * in INR. Both files follow them.
 * GET /api/mis/books/:id/export?kind=salaries&month=YYYY-MM — the month's salary grid in today's
 * sheet layout. It holds each person's pay, so only the book's manager or an admin gets it (403).
 */
export async function GET(request: Request, context: RouteContext) {
  const guard = await guardMis();
  if (guard.ok === false) return denied(guard);
  const { id } = await context.params;
  const q = new URL(request.url).searchParams;
  try {
    if (q.get('kind') === 'salaries') {
      const m = month.parse(q.get('month') ?? '');
      const draft = await getDraftMonth(guard.ctx, id, m);
      if (!draft.manages || !draft.splits) return NextResponse.json({ error: 'manager_only' }, { status: 403 });
      const lineName = (lineId: string | null) => draft.snapshot.serviceLines.find((l) => l.id === lineId)?.code ?? '–';
      return xlsx(await salariesWorkbook(draft.splits, lineName, m), `Salaries ${draft.snapshot.orgName} ${monthLabel(m)}.xlsx`);
    }
    const version = await getVersion(guard.ctx, q.get('version') ?? '');
    if (version.bookId !== id) return NextResponse.json({ error: 'not_found' }, { status: 404 });
    const views = parseViews(q.get('views'));
    const charts = parseCharts(q.get('charts'));
    const snapshot = q.get('currency') === 'USD' ? snapshotInUsd(version.snapshot, await systemUsdRates(ratesNeededFor(version.snapshot.month))).snapshot : version.snapshot;
    if (q.get('kind') === 'pdf') {
      return attachment(await misReportPdf(snapshot, { views, charts, versionSeq: version.seq }), reportPdfFileName(snapshot), 'application/pdf');
    }
    const draft = await getDraftMonth(guard.ctx, id, version.snapshot.month);
    const lineName = (lineId: string | null) => draft.snapshot.serviceLines.find((l) => l.id === lineId)?.name ?? '–';
    const splits = draft.manages ? draft.splits : null;
    return xlsx(await misReportWorkbook(snapshot, { splits, lineName, views, charts }), reportFileName(snapshot));
  } catch (e) {
    return misError(e);
  }
}
