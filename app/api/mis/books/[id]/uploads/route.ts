import { NextResponse } from 'next/server';
import { listUploads, stageAccountsUpload, stageSalesUpload, stageTbUpload, stageTimesheetUpload } from '@/db/repositories/mis';
import { denied, guardMis, MAX_FILE_BYTES, misError, month, type RouteContext } from '../../../_respond';

/**
 * GET  /api/mis/books/:id/uploads?month=YYYY-MM — the month's uploads, newest first.
 * POST /api/mis/books/:id/uploads — multipart: `file` (xlsx, or csv for a sales file; at most 10 MB), `kind` (accounts | tb | timesheet | sales),
 *      and optionally `month` (YYYY-MM; otherwise read from the file), `sheet` (timesheet sheet name)
 *      and `source` (upload | zoho; a timesheet exported from Zoho by hand is `zoho`, and a trial
 *      balance is always `upload`). The file is kept as uploaded and staged; Apply makes it the
 *      month's file. A `sales` file is a Tally sales register or a Zoho Books sales export; which one
 *      is read from its header row, so it takes no `source`. `accounts` is the menu's "Import Tally /
 *      Zoho Books Excel": the file is staged as a trial balance or a sales file, whichever it is.
 */
export async function GET(request: Request, context: RouteContext) {
  const guard = await guardMis();
  if (guard.ok === false) return denied(guard);
  const { id } = await context.params;
  try {
    const m = month.parse(new URL(request.url).searchParams.get('month') ?? '');
    return NextResponse.json({ uploads: await listUploads(guard.ctx, id, m) });
  } catch (e) {
    return misError(e);
  }
}

export async function POST(request: Request, context: RouteContext) {
  const guard = await guardMis();
  if (guard.ok === false) return denied(guard);
  const { id } = await context.params;
  const form = await request.formData().catch(() => null);
  const file = form?.get('file');
  const kind = String(form?.get('kind') ?? '');
  if (!(file instanceof File)) return NextResponse.json({ error: 'file_required' }, { status: 400 });
  if (file.size > MAX_FILE_BYTES) return NextResponse.json({ error: 'too_large' }, { status: 400 });
  if (kind !== 'accounts' && kind !== 'tb' && kind !== 'timesheet' && kind !== 'sales') return NextResponse.json({ error: 'bad_kind' }, { status: 400 });
  const source = String(form?.get('source') ?? '').trim() || undefined;
  if (source !== undefined && source !== 'upload' && !(source === 'zoho' && kind === 'timesheet')) return NextResponse.json({ error: 'bad_source' }, { status: 400 });
  const monthField = String(form?.get('month') ?? '').trim();
  const sheet = String(form?.get('sheet') ?? '').trim() || undefined;
  try {
    const m = monthField ? month.parse(monthField) : undefined;
    const bytes = new Uint8Array(await file.arrayBuffer());
    const staged =
      kind === 'accounts'
        ? await stageAccountsUpload(guard.ctx, id, { fileName: file.name, bytes, month: m })
        : kind === 'tb'
        ? await stageTbUpload(guard.ctx, id, { fileName: file.name, bytes, month: m })
        : kind === 'sales'
          ? await stageSalesUpload(guard.ctx, id, { fileName: file.name, bytes, month: m })
          : await stageTimesheetUpload(guard.ctx, id, { fileName: file.name, bytes, month: m, sheet, source: source as 'upload' | 'zoho' | undefined });
    return NextResponse.json(staged, { status: 201 });
  } catch (e) {
    return misError(e);
  }
}
