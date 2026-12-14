import { NextResponse } from 'next/server';
import { z } from 'zod';
import { rejectLargeBody } from '@/lib/api/body-limit';
import { requireAuth } from '@/auth/guards';
import { InputsForbiddenError, uploadSubjectDocument } from '@/db/repositories/compliance-inputs';
import { ClientDocumentsForbiddenError, MAX_FILES_PER_REQUEST_UPLOAD, UploadRejectedError } from '@/db/repositories/client-documents';

/**
 * POST /api/compliance-inputs/upload (multipart: engagementId, kind, key, label, file…) — staff
 * upload a needed document from the "What is needed" card of a registration or a compliance
 * period (owner, Dec 2026). The upload answers the subject's open request with that label, or a
 * new one, and is accepted at once. Nothing is sent to the client.
 */
const fields = z.object({
  engagementId: z.string().trim().min(1).max(80),
  kind: z.enum(['obligation', 'registration']),
  key: z.string().trim().min(1).max(120),
  label: z.string().trim().min(1).max(200),
});

export async function POST(request: Request) {
  const guard = await requireAuth();
  if (guard.ok === false) return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status });
  let form: FormData;
  try {
    const tooLarge = rejectLargeBody(request, 25 * 1024 * 1024);
    if (tooLarge) return tooLarge;
    form = await request.formData();
  } catch {
    return NextResponse.json({ ok: false, error: 'invalid_form' }, { status: 400 });
  }
  const parsed = fields.safeParse({
    engagementId: form.get('engagementId'),
    kind: form.get('kind'),
    key: form.get('key'),
    label: form.get('label'),
  });
  if (!parsed.success) return NextResponse.json({ ok: false, error: 'invalid_form' }, { status: 400 });
  const files = form.getAll('file').filter((f): f is File => f instanceof File && f.size > 0);
  if (files.length === 0) return NextResponse.json({ ok: false, error: 'Choose a file to upload' }, { status: 400 });
  if (files.length > MAX_FILES_PER_REQUEST_UPLOAD) {
    return NextResponse.json({ ok: false, error: `Up to ${MAX_FILES_PER_REQUEST_UPLOAD} files at a time` }, { status: 400 });
  }
  try {
    const out = await uploadSubjectDocument(guard.ctx, {
      ...parsed.data,
      files: await Promise.all(files.map(async (file) => ({ name: file.name, type: file.type, size: file.size, bytes: Buffer.from(await file.arrayBuffer()) }))),
    });
    if (!out) return NextResponse.json({ ok: false, error: 'not_found' }, { status: 404 });
    if (out.fileIds.length === 0) {
      return NextResponse.json({ ok: false, error: out.rejected[0]?.error ?? 'Upload failed', rejected: out.rejected }, { status: 422 });
    }
    return NextResponse.json({ ok: true, requestId: out.requestId, files: out.files, rejected: out.rejected }, { status: 201 });
  } catch (e) {
    if (e instanceof UploadRejectedError) return NextResponse.json({ ok: false, error: e.message }, { status: 422 });
    if (e instanceof InputsForbiddenError || e instanceof ClientDocumentsForbiddenError) return NextResponse.json({ ok: false, error: e.message }, { status: 403 });
    console.error('[compliance-inputs] upload failed', e instanceof Error ? e.message : e);
    return NextResponse.json({ ok: false, error: 'Upload failed' }, { status: 500 });
  }
}
