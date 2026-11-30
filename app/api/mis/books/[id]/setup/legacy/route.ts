import { NextResponse } from 'next/server';
import { importLegacyMapping } from '@/db/repositories/mis';
import { LegacyImportError, parseLegacyMisWorkbook } from '@/lib/mis/setup/import-legacy';
import { denied, guardMis, MAX_FILE_BYTES, misError, type RouteContext } from '../../../../_respond';

/**
 * POST /api/mis/books/:id/setup/legacy — multipart `file`: the client's existing MIS workbook.
 * Its "2. Mapping" sheet gives the service lines, report heads and ledger map. Manager only.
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
    let setup;
    try {
      setup = await parseLegacyMisWorkbook(new Uint8Array(await file.arrayBuffer()));
    } catch (e) {
      if (e instanceof LegacyImportError) return NextResponse.json({ error: e.code }, { status: 400 });
      throw e;
    }
    return NextResponse.json(await importLegacyMapping(guard.ctx, id, setup));
  } catch (e) {
    return misError(e);
  }
}
