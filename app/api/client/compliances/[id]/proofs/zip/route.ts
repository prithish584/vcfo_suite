import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuth } from '@/auth/guards';
import { complianceErrorStatus, listFilingProofFiles } from '@/db/repositories/client-compliances';
import { publicErrorMessage } from '@/lib/api-error';
import { storageZipResponse } from '../../../../../documents/_lib/storage-zip';

type Ctx = { params: Promise<{ id: string }> };

const paramsSchema = z.object({ id: z.string().uuid() });

/**
 * GET /api/client/compliances/:id/proofs/zip — every stored proof of one filing as one ZIP (the
 * "Download all" of the proof list). Same scope as the proof list: a client reaches only its own
 * engagements, staff their scope; any other filing is a 404. At most 100 files or 250 MB.
 */
export async function GET(_request: Request, ctx: Ctx) {
  const guard = await requireAuth();
  if (guard.ok === false) return NextResponse.json({ error: guard.error }, { status: guard.status });
  const parsed = paramsSchema.safeParse(await ctx.params);
  if (!parsed.success) return NextResponse.json({ error: 'invalid_id' }, { status: 400 });
  try {
    const { companyName, files } = await listFilingProofFiles(guard.ctx, parsed.data.id);
    return storageZipResponse({ label: 'Filing proofs', companyName, files });
  } catch (e) {
    const status = complianceErrorStatus(e);
    if (status == null) throw e;
    return NextResponse.json({ error: publicErrorMessage(e, 'request_failed') }, { status });
  }
}
