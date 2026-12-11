import { NextResponse } from 'next/server';
import { can } from '@/lib/access/effective';
import { getDraftMonth, resolveReport } from '@/db/repositories/mis';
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
 * GET /api/mis/books/:id/export?kind=report&version=<id>|month=<YYYY-MM>&views=<views> — the Excel report of a
 * published version, or of the month report for a month under the close (`resolveReport`) (`src/lib/mis/report/workbook.ts`). The book's manager or an admin also gets
 * the Salary detail sheet; anyone else who can read the book gets the report without it.
 * `kind=pack` is the old name.
 * GET /api/mis/books/:id/export?kind=pdf&version=<id>&views=<views> — the same version as a PDF
 * (`src/lib/mis/report/pdf.tsx`). Anyone who can read the version gets it; it never holds per-person
 * pay, so it is the same file for every reader.
 * `views` ("org:line,clients:bar,lines:donut", `src/lib/mis/views.ts`) is how the viewer's dashboard
 * draws each section; both files draw their charts the same way. Missing or unknown parts keep the
 * defaults.
 * `charts` ("org:bar,clients:donut") is each section's chart type; both files follow it.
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
      // Access control: per-person pay needs the Salaries box (docs/specs/access-control/PLAN.md).
      if (!can(guard.ctx, 'mis_salaries.view')) return NextResponse.json({ error: 'no_access:mis_salaries.view' }, { status: 403 });
      const m = month.parse(q.get('month') ?? '');
      const draft = await getDraftMonth(guard.ctx, id, m);
      if (!draft.manages || !draft.splits) return NextResponse.json({ error: 'manager_only' }, { status: 403 });
      const lineName = (lineId: string | null) => draft.snapshot.serviceLines.find((l) => l.id === lineId)?.code ?? '–';
      return xlsx(await salariesWorkbook(draft.splits, lineName, m), `Salaries ${draft.snapshot.orgName} ${monthLabel(m)}.xlsx`);
    }
    // A month under the close draws its month report (src/lib/mis/close.ts); an earlier month its version.
    const report = await resolveReport(guard.ctx, id, { versionId: q.get('version'), month: q.get('month') });
    const views = parseViews(q.get('views'));
    const charts = parseCharts(q.get('charts'));
    const snapshot = report.snapshot;
    if (q.get('kind') === 'pdf') {
      return attachment(await misReportPdf(snapshot, { views, charts, versionSeq: report.seq }), reportPdfFileName(snapshot), 'application/pdf');
    }
    const draft = await getDraftMonth(guard.ctx, id, snapshot.month);
    const lineName = (lineId: string | null) => draft.snapshot.serviceLines.find((l) => l.id === lineId)?.name ?? '–';
    // The Salary detail sheet only for people with the Salaries box.
    const splits = draft.manages && can(guard.ctx, 'mis_salaries.view') ? draft.splits : null;
    return xlsx(await misReportWorkbook(snapshot, { splits, lineName, views, charts }), reportFileName(snapshot));
  } catch (e) {
    return misError(e);
  }
}
