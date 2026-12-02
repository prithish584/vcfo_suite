import { NextResponse } from 'next/server';
import { listUploads, stageAccountsUpload, stageMonthFiles, stageSalesUpload, stageTbUpload, stageTimesheetUpload } from '@/db/repositories/mis';
import { denied, guardMis, MAX_FILE_BYTES, misError, month, type RouteContext } from '../../../_respond';
import { excelFilesInZip, isPlainZip, ZipImportError } from '@/lib/mis/uploads/unzip';

/**
 * GET  /api/mis/books/:id/uploads?month=YYYY-MM — the month's uploads, newest first.
 * POST /api/mis/books/:id/uploads — multipart: `file` (xlsx, or csv for a sales file; at most 10 MB), `kind` (accounts | tb | timesheet | sales),
 *      and optionally `month` (YYYY-MM; otherwise read from the file), `sheet` (timesheet sheet name)
 *      and `source` (upload | zoho; a timesheet exported from Zoho by hand is `zoho`, and a trial
 *      balance is always `upload`). The file is kept as uploaded and staged; Apply makes it the
 *      month's file. A `sales` file is a Tally sales register or a Zoho Books sales export; which one
 *      is read from its header row, so it takes no `source`. `accounts` is the menu's "Import Tally /
 *      Zoho Books Excel": the file is staged as a trial balance or a sales file, whichever it is.
 *      A `timesheet` may bring a second file in `file2` (same 10 MB limit): the entomo pay register and
 *      the day-by-day timesheet, in either order, which are read together as one month. One of those
 *      two on its own is 400 `need_timesheet_file` (a pay register came alone) or `need_pay_register`
 *      (a day-by-day timesheet came alone). The pair is also refused with 400 `month_required` (no
 *      month given and none readable) and `no_hours_in_month` (no timesheet entry in that month).
 *      One zip may be sent as `file` in place of the files themselves (at most 40 MB, 80 Excel or CSV
 *      files inside), from the `accounts` or the `timesheet` import alike: each file inside is staged as
 *      what it is (trial balance, client sales, or the entomo salaries and hours), and the answer is
 *      the first staged upload with the others in `others` and the files left out in `skipped`. Two
 *      `accounts` files sent as `file` and `file2` are sorted the same way. A zip is refused with 400
 *      `bad_zip`, `empty_zip`, `zip_too_large` or `zip_too_many_files`.
 */
/** The largest zip accepted; its Excel files are still limited one by one, and in total once opened. */
const MAX_ZIP_BYTES = 40 * 1024 * 1024;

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
  // A zip of the month's Excel files may be larger than one workbook; what it unpacks to is limited when it is opened.
  const zipped = /\.zip$/i.test(file.name);
  if (file.size > (zipped ? MAX_ZIP_BYTES : MAX_FILE_BYTES)) return NextResponse.json({ error: 'too_large' }, { status: 400 });
  // A file input left empty still posts a nameless, zero-byte part; that is no second file.
  const second = form?.get('file2');
  const file2 = second instanceof File && second.size > 0 ? second : null;
  if (file2 && file2.size > MAX_FILE_BYTES) return NextResponse.json({ error: 'too_large' }, { status: 400 });
  if (kind !== 'accounts' && kind !== 'tb' && kind !== 'timesheet' && kind !== 'sales') return NextResponse.json({ error: 'bad_kind' }, { status: 400 });
  const source = String(form?.get('source') ?? '').trim() || undefined;
  if (file2 && kind !== 'timesheet' && kind !== 'accounts') return NextResponse.json({ error: 'one_file_only' }, { status: 400 });
  if (source !== undefined && source !== 'upload' && !(source === 'zoho' && kind === 'timesheet')) return NextResponse.json({ error: 'bad_source' }, { status: 400 });
  const monthField = String(form?.get('month') ?? '').trim();
  const sheet = String(form?.get('sheet') ?? '').trim() || undefined;
  try {
    const m = monthField ? month.parse(monthField) : undefined;
    let bytes: Uint8Array = new Uint8Array(await file.arrayBuffer());
    let fileName = file.name;
    // A zip holding the Excel files (owner, 3 Dec 2026): the timesheet import reads all of them
    // together; every other import takes a zip of exactly one file.
    let unzipped: Array<{ fileName: string; bytes: Uint8Array }> | null = null;
    if (zipped || isPlainZip(bytes)) {
      if (file2) return NextResponse.json({ error: 'one_file_only' }, { status: 400 });
      try {
        unzipped = excelFilesInZip(bytes);
      } catch (e) {
        if (e instanceof ZipImportError) return NextResponse.json({ error: e.code }, { status: 400 });
        throw e;
      }
      if (unzipped.some((f) => f.bytes.length > MAX_FILE_BYTES)) return NextResponse.json({ error: 'too_large' }, { status: 400 });
      if (unzipped.length > 1 && kind !== 'timesheet' && kind !== 'accounts') return NextResponse.json({ error: 'one_file_only' }, { status: 400 });
      bytes = unzipped[0].bytes;
      fileName = unzipped[0].fileName;
    }
    const second = file2 ? { fileName: file2.name, bytes: new Uint8Array(await file2.arrayBuffer()) } : null;
    const files = unzipped && unzipped.length > 1 ? unzipped : second ? [{ fileName, bytes }, second] : undefined;
    // A zip from either menu import, or two accounts files picked together, is sorted file by file:
    // each is staged as what it is. The first staged upload answers as a single upload does, and the
    // rest ride along in `others`; files that could not be used are named in `skipped`.
    if ((unzipped && (kind === 'accounts' || kind === 'timesheet')) || (kind === 'accounts' && second)) {
      const batch = await stageMonthFiles(guard.ctx, id, { files: files ?? [{ fileName, bytes }], month: m });
      const [first, ...others] = batch.staged;
      return NextResponse.json({ ...first, ...(others.length ? { others } : {}), ...(batch.skipped.length ? { skipped: batch.skipped } : {}) }, { status: 201 });
    }
    const staged =
      kind === 'accounts'
        ? await stageAccountsUpload(guard.ctx, id, { fileName, bytes, month: m })
        : kind === 'tb'
        ? await stageTbUpload(guard.ctx, id, { fileName, bytes, month: m })
        : kind === 'sales'
          ? await stageSalesUpload(guard.ctx, id, { fileName, bytes, month: m })
          : await stageTimesheetUpload(guard.ctx, id, {
              fileName,
              bytes,
              files,
              month: m,
              sheet,
              source: source as 'upload' | 'zoho' | undefined,
            });
    return NextResponse.json(staged, { status: 201 });
  } catch (e) {
    return misError(e);
  }
}
