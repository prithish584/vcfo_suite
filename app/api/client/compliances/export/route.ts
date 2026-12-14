import { NextResponse } from 'next/server';
import { requireAuth } from '@/auth/guards';
import { getPortalFilings } from '@/db/repositories/client-compliances';
import { parseFyParam } from '@/lib/compliance/filings';
import { standardDownloadName } from '@/lib/files/download-name';
import { portalReportRows } from '@/lib/compliance/filing-report/portal-rows';
import { parseReportFormat } from '@/lib/compliance/filing-report/filing-report';
import { buildReportFile, reportResponse } from '@/lib/compliance/filing-report/filing-report-files';
import { fyStartOfIso, fyStartsInRange, inDateRange, parseDateRange, rangeFileKey, rangeTitle } from '@/lib/compliance/date-range';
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

/**
 * GET /api/client/compliances/export?range=&from=&to=&cadence=&area=&status=&engagement= — the
 * Filings view as a file. `range` (a Date Range preset, or `custom` with `from` and `to`) keeps the
 * filings due in that range, across every financial year it touches; `fy=` still works for older
 * links. `format=csv` (default, as before), `pdf` or `xlsx` (Filing Status Report). `engagement` is for staff.
 */
export async function GET(request: Request) {
  const guard = await requireAuth();
  if (guard.ok === false) return NextResponse.json({ error: guard.error }, { status: guard.status });
  const p = new URL(request.url).searchParams;
  const format = parseReportFormat(p.get('format'), 'csv');
  if (!format) return NextResponse.json({ error: 'invalid_format' }, { status: 400 });
  const today = todayIso();
  const engagementId = p.get('engagement') ?? undefined;
  const range = p.get('range') ? parseDateRange({ range: p.get('range'), from: p.get('from'), to: p.get('to') }, today) : null;
  // With a Date Range the report's year sheets cover the financial year the range ends in.
  const fy = range ? fyStartOfIso(range.to) : parseFyParam(p.get('fy'));
  let rows = range
    ? (await Promise.all(fyStartsInRange(range).map((y) => getPortalFilings(guard.ctx, { fyStartYear: y, engagementId })))).flat().filter((r) => inDateRange(r.dueDate, range))
    : await getPortalFilings(guard.ctx, { fyStartYear: fy ?? undefined, engagementId });
  const cadence = p.get('cadence');
  if (cadence && CADENCE[cadence]) rows = rows.filter((r) => CADENCE[cadence]!.includes(r.frequency.toLowerCase()));
  const area = p.get('area') as AreaFilter | null;
  if (area && area !== 'all' && AREAS.some((a) => a.id === area)) rows = rows.filter((r) => r.area === area);
  const status = p.get('status') as CompStatus | 'all' | null;
  if (status && status !== 'all' && STATUSES.includes(status)) rows = rows.filter((r) => statusOf(r, today) === status);
  // GL-08: `Filings-<FY>[-<cadence>]_<Client>_<DD-MM-YYYY>.<ext>`; the client name only when every row is one company.
  const companies = new Set(rows.map((r) => r.companyName));
  const clientName = companies.size === 1 ? [...companies][0] : null;
  const label = `Filings ${range ? rangeFileKey(range) : fy ? fyLabelOf(fy) : 'All'}${cadence ? ` ${cadence}` : ''}`;
  if (format !== 'csv') {
    const filters = [range ? `Date range: ${rangeTitle(range)}` : '', cadence && CADENCE[cadence] ? `Frequency: ${cadence}` : '', area && area !== 'all' && AREAS.some((a) => a.id === area) ? `Act: ${area}` : '', status && STATUSES.includes(status) ? `Status: ${status}` : ''].filter(Boolean);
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
