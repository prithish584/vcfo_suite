import { NextResponse } from 'next/server';
import { readFilingDocument } from '@/db/repositories/assist-filings';
import { recordAuditEvent } from '@/db/repositories/audit-events';
import { NO_STORE, assistStaff, filingError, notFound } from '@/lib/mca-filing/route-helpers';
import { attachmentDisposition } from '@/lib/files/download-name';

type RouteContext = { params: Promise<{ id: string; docId: string }> };

/**
 * GET /api/assist/engagements/[id]/filing/documents/[docId]/file — one filing PDF as base64, for
 * the extension's signed upload and the card's Open link. Another engagement's document is 404.
 * The read is audited. Staff only; 503 while VCFO_ASSIST_ENABLED is not on.
 *
 * `?disposition=attachment` sends the file itself as a download (the page stays), and
 * `?disposition=inline` sends a PDF to show in a new tab. Without it the answer stays the JSON
 * the extension reads.
 */
export async function GET(request: Request, context: RouteContext) {
  const auth = await assistStaff();
  if (auth.ok === false) return auth.response;
  const { id, docId } = await context.params;
  try {
    const file = await readFilingDocument(auth.ctx, id, docId);
    if (!file) return notFound();
    await recordAuditEvent(auth.ctx, {
      engagementId: file.dbId,
      action: 'assist_filing.document_read',
      summary: `Fetched a filing PDF (${file.kind === 'signed_pdf' ? 'signed' : 'portal'})`,
      metadata: { documentId: docId, form: file.form, kind: file.kind },
    });
    const disposition = new URL(request.url).searchParams.get('disposition');
    if (disposition === 'attachment' || disposition === 'inline') {
      const isPdf = (file.contentType ?? '').toLowerCase().startsWith('application/pdf');
      const kind = disposition === 'inline' && isPdf ? 'inline' : 'attachment';
      return new NextResponse(new Uint8Array(file.bytes), {
        status: 200,
        headers: {
          ...NO_STORE,
          'Content-Type': isPdf ? 'application/pdf' : 'application/octet-stream',
          'Content-Disposition': attachmentDisposition(file.fileName, kind),
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }
    return NextResponse.json({ ok: true, fileName: file.fileName, contentType: file.contentType, base64: file.bytes.toString('base64') }, { headers: NO_STORE });
  } catch (e) {
    return filingError(e, 'filing document read');
  }
}
