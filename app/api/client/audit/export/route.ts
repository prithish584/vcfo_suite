import { NextResponse } from 'next/server';
import { requireAuth } from '@/auth/guards';
import { ClientAuditError, listClientAuditEvents } from '@/db/repositories/client-audit';
import { toCsv } from '@/lib/doc-kit';
import { recordExport } from '@/lib/exports/record-export';
import { standardDownloadName } from '@/lib/files/download-name';

/**
 * GET /api/client/audit/export?cat=Documents&who=sbc|client&q=text — CSV of the
 * filtered client-safe audit (no emails, no ids, no raw metadata).
 */
export async function GET(request: Request) {
  const guard = await requireAuth();
  if (guard.ok === false) return NextResponse.json({ error: guard.error }, { status: guard.status });
  const url = new URL(request.url);
  const cat = url.searchParams.get('cat') ?? '';
  const who = url.searchParams.get('who') ?? '';
  const q = (url.searchParams.get('q') ?? '').trim().toLowerCase();
  try {
    const { events, companyName } = await listClientAuditEvents(guard.ctx, { limit: 2000 });
    const rows = events.filter(
      (e) =>
        (!cat || e.cat === cat) &&
        (!who || e.who.side === who) &&
        (!q || `${e.action} ${e.subject} ${e.who.name}`.toLowerCase().includes(q)),
    );
    // The kit's CSV: BOM, CRLF, safe quoting, and a leading apostrophe on text that would run as a formula.
    const csv = toCsv(
      ['Date', 'Time (IST)', 'Type', 'What', 'Subject', 'Who', 'Role', 'Result', 'Details'],
      rows.map((e) => [e.day, e.time, e.cat, e.action, e.subject, e.who.name, e.who.role, e.result, e.facts.map((f) => `${f.k}: ${f.v}`).join(' · ')]),
    );
    const fileName = standardDownloadName('Audit Log', companyName, 'csv');
    await recordExport(guard.ctx, { kind: 'client_audit', format: 'csv', fileName, body: csv });
    return new NextResponse(csv, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${fileName}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (e) {
    if (e instanceof ClientAuditError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
}
