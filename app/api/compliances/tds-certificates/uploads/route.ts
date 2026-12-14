import { NextResponse } from 'next/server';
import { MAX_TDS_ZIP_BYTES, parsePeriod, stageTdsUpload } from '@/db/repositories/tds-certificates';
import { denied, guardTds, tdsError } from '../_respond';

/**
 * POST /api/compliances/tds-certificates/uploads — multipart: `file` (the TRACES zip or one PDF, at
 * most 50 MB), `client`, `form`, `fy`, `quarter`, optionally `password` (opens the zip here and is
 * never kept) and `saveToSharepoint` ("true" saves the zip to the client's SharePoint folder when
 * saving is switched on). The PDFs are staged; the answer is the zip's read card.
 */
export async function POST(request: Request) {
  const guard = await guardTds();
  if (guard.ok === false) return denied(guard);
  const form = await request.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof File) || file.size === 0) return NextResponse.json({ error: 'file_required' }, { status: 400 });
  if (file.size > MAX_TDS_ZIP_BYTES) return NextResponse.json({ error: 'too_large' }, { status: 400 });
  if (!/\.(zip|pdf)$/i.test(file.name)) return NextResponse.json({ error: 'zip_or_pdf_only' }, { status: 400 });
  try {
    const period = parsePeriod({ form: String(form?.get('form') ?? ''), fy: String(form?.get('fy') ?? ''), quarter: String(form?.get('quarter') ?? '') });
    const password = form?.get('password');
    const card = await stageTdsUpload(guard.ctx, {
      engagementId: String(form?.get('client') ?? ''),
      period,
      fileName: file.name,
      bytes: new Uint8Array(await file.arrayBuffer()),
      password: typeof password === 'string' ? password : null,
      source: 'upload',
      saveToSharepoint: String(form?.get('saveToSharepoint') ?? '') === 'true',
    });
    return NextResponse.json(card, { status: 201 });
  } catch (e) {
    return tdsError(e);
  }
}
