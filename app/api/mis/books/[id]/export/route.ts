import { NextResponse } from 'next/server';
import { getDraftMonth, getVersion } from '@/db/repositories/mis';
import { monthLabel } from '@/lib/mis/format';
import { misReportWorkbook, reportFileName } from '@/lib/mis/report/workbook';
import { XLSX_TYPE } from '@/lib/mis/send';
import { salariesWorkbook } from '@/lib/mis/xlsx';
import { denied, guardMis, misError, month, type RouteContext } from '../../../_respond';

function xlsx(bytes: Uint8Array, fileName: string) {
  const ascii = fileName.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '');
  return new NextResponse(Buffer.from(bytes), {
    headers: {
      'Content-Type': XLSX_TYPE,
      'Content-Disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      'Cache-Control': 'no-store',
    },
  });
}

/**
 * GET /api/mis/books/:id/export?kind=report&version=<id> — the Excel report of a published version
 * (`src/lib/mis/report/workbook.ts`). The book's manager or an admin also gets the Salary detail
 * sheet; anyone else who can read the book gets the report without it. `kind=pack` is the old name.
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
    const draft = await getDraftMonth(guard.ctx, id, version.snapshot.month);
    const lineName = (lineId: string | null) => draft.snapshot.serviceLines.find((l) => l.id === lineId)?.name ?? '–';
    const splits = draft.manages ? draft.splits : null;
    return xlsx(await misReportWorkbook(version.snapshot, { splits, lineName }), reportFileName(version.snapshot));
  } catch (e) {
    return misError(e);
  }
}
