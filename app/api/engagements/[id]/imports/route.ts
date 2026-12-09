import { NextResponse } from 'next/server';
import { requireAnyRole } from '@/auth/guards';
import { noDemo } from '@/lib/demo-logins';
import { createTrackerImport, listTrackerImports } from '@/db/repositories/compliance-imports';
import { MAX_TRACKER_BYTES, isTrackerFileName } from '@/lib/onboarding/import/constants';
import { IMPORT_STAFF, importErrorResponse } from './_respond';

type RouteContext = { params: Promise<{ id: string }> };

/**
 * GET /api/engagements/:id/imports: the project's tracker imports, newest first, and what this
 * person may do with them. Staff who reach the project only.
 */
export async function GET(_request: Request, context: RouteContext) {
  const guard = await requireAnyRole(...IMPORT_STAFF);
  if (guard.ok === false) return NextResponse.json({ error: guard.error }, { status: guard.status });
  const { id } = await context.params;
  const state = await listTrackerImports(guard.ctx, id);
  if (!state) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  return NextResponse.json(state);
}

/**
 * POST /api/engagements/:id/imports: form field `file`, the client's compliance tracker (.xlsx)
 * from the person's computer. Reads it and stores a preview; the calendar does not change until a
 * manager or admin publishes it. The file itself is not kept.
 */
export async function POST(request: Request, context: RouteContext) {
  const guard = noDemo(await requireAnyRole(...IMPORT_STAFF));
  if (guard.ok === false) return NextResponse.json({ error: guard.error }, { status: guard.status });
  const { id } = await context.params;
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: 'Choose the tracker file to upload.' }, { status: 400 });
  }
  const file = form.get('file');
  if (!(file instanceof File)) return NextResponse.json({ error: 'Choose the tracker file to upload.' }, { status: 400 });
  if (!isTrackerFileName(file.name)) return NextResponse.json({ error: 'Upload the tracker as an .xlsx file.' }, { status: 400 });
  if (file.size > MAX_TRACKER_BYTES) {
    return NextResponse.json({ error: 'The file is larger than 10 MB, so it is not a compliance tracker.' }, { status: 400 });
  }
  try {
    const view = await createTrackerImport(guard.ctx, id, { fileName: file.name, bytes: new Uint8Array(await file.arrayBuffer()) });
    return NextResponse.json({ import: view });
  } catch (err) {
    return importErrorResponse(err, 'import_failed');
  }
}
