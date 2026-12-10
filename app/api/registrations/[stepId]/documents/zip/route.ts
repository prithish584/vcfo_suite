import { NextResponse } from 'next/server';
import { requireAuth } from '@/auth/guards';
import { listRegistrationDocuments } from '@/db/repositories/credentials';
import { recordAuditEvent } from '@/db/repositories/audit-events';
import { checkZipDownloadRateLimit } from '@/lib/api/rate-limit';
import { getItem } from '@/data/checklist';
import { credentialsError } from '../../../../client/credentials/_respond';
import { storageZipResponse } from '../../../../documents/_lib/storage-zip';
import { parseRegistrationDocumentsParams } from '../_params';

type RouteContext = { params: Promise<{ stepId: string }> };

/**
 * GET /api/registrations/:stepId/documents/zip?engagementId= — the "Download all" of a
 * registration: one ZIP of exactly the files the documents list shows this caller (same access
 * rules), at most 100 files or 250 MB. The download is audited and rate-limited per person.
 */
export async function GET(request: Request, context: RouteContext) {
  const guard = await requireAuth();
  if (guard.ok === false) return NextResponse.json({ ok: false, error: guard.error }, { status: guard.status });
  if (!checkZipDownloadRateLimit(guard.ctx.userId)) return NextResponse.json({ ok: false, error: 'rate_limited' }, { status: 429 });
  const parsed = parseRegistrationDocumentsParams(request, (await context.params).stepId);
  if (!parsed.success) return NextResponse.json({ ok: false, error: 'invalid_query' }, { status: 400 });
  try {
    const out = await listRegistrationDocuments(guard.ctx, parsed.data);
    const title = getItem(out.stepId)?.title ?? 'Registration';
    const response = storageZipResponse({ label: `${title} documents`, companyName: out.companyName, files: out.files });
    if (response.ok) {
      void recordAuditEvent(guard.ctx, {
        engagementId: out.engagementId,
        action: 'registrations.documents_zip',
        summary: `downloaded the ${title} documents as ZIP`,
        metadata: { stepId: out.stepId, files: out.files.length },
      });
    }
    return response;
  } catch (e) {
    return credentialsError(e);
  }
}
