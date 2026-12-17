import { NextResponse } from 'next/server';
import { requireAnyRole } from '@/auth/guards';
import {
  applyClientCalendar,
  checkClientCalendar,
  ClientCalendarImportError,
  MAX_CLIENT_CALENDAR_BYTES,
} from '@/db/repositories/client-calendar-import';
import { publicErrorMessage } from '@/lib/api-error';
import { noDemo } from '@/lib/demo-logins';
import { IMPORT_STAFF } from '../imports/_respond';

type RouteContext = { params: Promise<{ id: string }> };

/**
 * POST /api/engagements/:id/calendar-workbook: form fields `file`, the client's calendar input
 * workbook (.xlsx), and `apply` ("1" to apply). Without `apply` it only compares the workbook with
 * the client's calendar. With it, an admin or manager switches on the filings the calendar is
 * missing and sets the owners the workbook names (`src/db/repositories/client-calendar-import.ts`).
 * Staff who reach the project only. The file itself is not kept.
 */
export async function POST(request: Request, context: RouteContext) {
  const guard = noDemo(await requireAnyRole(...IMPORT_STAFF));
  if (guard.ok === false) return NextResponse.json({ error: guard.error }, { status: guard.status });
  const { id } = await context.params;
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: 'Choose the calendar workbook to upload.' }, { status: 400 });
  }
  const file = form.get('file');
  if (!(file instanceof File)) return NextResponse.json({ error: 'Choose the calendar workbook to upload.' }, { status: 400 });
  if (file.size > MAX_CLIENT_CALENDAR_BYTES) {
    return NextResponse.json({ error: 'The file is larger than 10 MB, so it is not a calendar workbook.' }, { status: 400 });
  }
  const input = { fileName: file.name, bytes: new Uint8Array(await file.arrayBuffer()) };
  try {
    if (form.get('apply') === '1') return NextResponse.json(await applyClientCalendar(guard.ctx, id, input));
    return NextResponse.json(await checkClientCalendar(guard.ctx, id, input));
  } catch (err) {
    if (err instanceof ClientCalendarImportError) return NextResponse.json({ error: err.message }, { status: err.status });
    const message = publicErrorMessage(err, 'calendar_workbook_failed');
    const status = message === 'not_found' ? 404 : message === 'not_permitted' ? 403 : message === 'calendar_workbook_failed' ? 500 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
