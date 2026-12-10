import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuth } from '@/auth/guards';
import { complianceErrorStatus, listFilingProofFiles } from '@/db/repositories/client-compliances';
import { recordAuditEvent } from '@/db/repositories/audit-events';
import { publicErrorMessage } from '@/lib/api-error';
import { checkZipDownloadRateLimit } from '@/lib/api/rate-limit';
import { storageZipResponse } from '../../../../../documents/_lib/storage-zip';

type Ctx = { params: Promise<{ id: string }> };

const paramsSchema = z.object({ id: z.string().uuid() });

/**
 * GET /api/client/compliances/:id/proofs/zip — every stored proof of one filing as one ZIP (the
 * "Download all" of the proof list). Same scope as the proof list: a client reaches only its own
 * engagements, staff their scope; any other filing is a 404. At most 100 files or 250 MB; audited and rate-limited per person.
 */
export async function GET(_request: Request, ctx: Ctx) {
  const guard = await requireAuth();
  if (guard.ok === false) return NextResponse.json({ error: guard.error }, { status: guard.status });
  if (!checkZipDownloadRateLimit(guard.ctx.userId)) return NextResponse.json({ error: 'rate_limited' }, { status: 429 });
  const parsed = paramsSchema.safeParse(await ctx.params);
  if (!parsed.success) return NextResponse.json({ error: 'invalid_id' }, { status: 400 });
  try {
    const { engagementId, companyName, files } = await listFilingProofFiles(guard.ctx, parsed.data.id);
    const response = storageZipResponse({ label: 'Filing proofs', companyName, files });
    if (response.ok) {
      void recordAuditEvent(guard.ctx, {
        engagementId,
        action: 'compliances.proofs_zip',
        summary: 'downloaded the filing proofs as ZIP',
        metadata: { instanceId: parsed.data.id, files: files.length },
      });
    }
    return response;
  } catch (e) {
    const status = complianceErrorStatus(e);
    if (status == null) throw e;
    return NextResponse.json({ error: publicErrorMessage(e, 'request_failed') }, { status });
  }
}
