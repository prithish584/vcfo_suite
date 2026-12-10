import { NextResponse } from 'next/server';
import { requireAuth } from '@/auth/guards';
import { getPortalFilings } from '@/db/repositories/client-compliances';
import { parseFyParam } from '@/lib/compliance/filings';
import { standardDownloadName } from '@/lib/files/download-name';
import { portalReportRows } from '@/lib/compliance/filing-report/portal-rows';
import { parseReportFormat } from '@/lib/compliance/filing-report/filing-report';
import { buildReportFile, reportResponse } from '@/lib/compliance/filing-report/filing-report-files';
import {
  AREAS,
  fyLabelOf,
  filingsCsv,
  statusOf,
  todayIso,
  type AreaFilter,
  type CompStatus,
} from '@/lib/client-portal/compliances';

const STATUSES = ['ok', 'due', 'over', 'up'];

const CADENCE: Record<string, string[]> = {
  monthly: ['monthly'],
  quarterly: ['quarterly', 'half-yearly'],
  annual: ['annual', 'one-time'],
};

/** GET /api/client/compliances/export?fy=&cadence=&area=&status=&engagement= — the Filings view as a file. `format=csv` (default, as before), `pdf` or `xlsx` (Filing Status Report). `engagement` is for staff. */
export async function GET(request: Request) {
  const guard = await requireAuth();
  if (guard.ok === false) return NextResponse.json({ error: guard.error }, { status: guard.status });
  const p = new URL(request.url).searchParams;
  const format = parseReportFormat(p.get('format'), 'csv');
  if (!format) return NextResponse.json({ error: 'invalid_format' }, { status: 400 });
  const fy = parseFyParam(p.get('fy'));
  const today = todayIso();
  let rows = await getPortalFilings(guard.ctx, { fyStartYear: fy ?? undefined, engagementId: p.get('engagement') ?? undefined });
  const cadence = p.get('cadence');
  if (cadence && CADENCE[cadence]) rows = rows.filter((r) => CADENCE[cadence]!.includes(r.frequency.toLowerCase()));
  const area = p.get('area') as AreaFilter | null;
  if (area && area !== 'all' && AREAS.some((a) => a.id === area)) rows = rows.filter((r) => r.area === area);
  const status = p.get('status') as CompStatus | 'all' | null;
  if (status && status !== 'all' && STATUSES.includes(status)) rows = rows.filter((r) => statusOf(r, today) === status);
  // GL-08: `Filings-<FY>[-<cadence>]_<Client>_<DD-MM-YYYY>.<ext>`; the client name only when every row is one company.
  const companies = new Set(rows.map((r) => r.companyName));
  const clientName = companies.size === 1 ? [...companies][0] : null;
  const label = `Filings ${fy ? fyLabelOf(fy) : 'All'}${cadence ? ` ${cadence}` : ''}`;
  if (format !== 'csv') {
    const filters = [cadence && CADENCE[cadence] ? `Frequency: ${cadence}` : '', area && area !== 'all' && AREAS.some((a) => a.id === area) ? `Area: ${area}` : '', status && STATUSES.includes(status) ? `Status: ${status}` : ''].filter(Boolean);
    const file = await buildReportFile(format, portalReportRows(rows, today), { filters, fyLabel: fy ? fyLabelOf(fy) : undefined }, 'portal');
    const name = standardDownloadName(label, clientName, format);
    return reportResponse({ ...file, fileName: name });
  }
  const name = standardDownloadName(label, clientName, 'csv');
  return new Response('﻿' + filingsCsv(rows, today), {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="${name}"`,
      'cache-control': 'no-store',
    },
  });
}
