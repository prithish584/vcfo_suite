import { NextResponse } from 'next/server';
import { importAllocSheet } from '@/db/repositories/mis';
import { AllocImportError, parseServiceLineAlloc } from '@/lib/mis/timesheet/import-alloc';
import { denied, guardMis, MAX_FILE_BYTES, misError, month, type RouteContext } from '../../../../_respond';

/**
 * POST /api/mis/books/:id/employees/import — multipart `file` (the workbook holding the hand-kept
 * "Sevice Line Alloc" sheet) and `fromMonth` (YYYY-MM). Starts or refreshes the master; the book's
 * manager only.
 */
export async function POST(request: Request, context: RouteContext) {
  const guard = await guardMis();
  if (guard.ok === false) return denied(guard);
  const { id } = await context.params;
  const form = await request.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof File)) return NextResponse.json({ error: 'file_required' }, { status: 400 });
  if (file.size > MAX_FILE_BYTES) return NextResponse.json({ error: 'too_large' }, { status: 400 });
  try {
    const from = month.parse(String(form?.get('fromMonth') ?? ''));
    let rows;
    try {
      rows = await parseServiceLineAlloc(new Uint8Array(await file.arrayBuffer()));
    } catch (e) {
      if (e instanceof AllocImportError) return NextResponse.json({ error: e.code }, { status: 400 });
      throw e;
    }
    return NextResponse.json(await importAllocSheet(guard.ctx, id, rows, from));
  } catch (e) {
    return misError(e);
  }
}
