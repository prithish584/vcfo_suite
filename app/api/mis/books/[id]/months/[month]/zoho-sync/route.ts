import { NextResponse } from 'next/server';
import { syncTimesheetFromZoho } from '@/lib/mis/sources/zoho';
import { denied, guardMis, misError, month, type RouteContext } from '../../../../../_respond';

/**
 * POST /api/mis/books/:id/months/:month/zoho-sync — Sync from Zoho: fetches the client's
 * entomo-style sheet from Zoho and stages it like an upload (201, the same body as an upload).
 * 409 `zoho_not_set_up` until the book has a Zoho source; 409 `zoho_source_not_ready` while the
 * reader for that kind of source is not written yet.
 */
export async function POST(_request: Request, context: RouteContext<{ id: string; month: string }>) {
  const guard = await guardMis();
  if (guard.ok === false) return denied(guard);
  const { id, month: m } = await context.params;
  try {
    return NextResponse.json(await syncTimesheetFromZoho(guard.ctx, id, month.parse(m)), { status: 201 });
  } catch (e) {
    return misError(e);
  }
}
