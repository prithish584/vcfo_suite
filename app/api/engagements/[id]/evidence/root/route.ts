import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAnyRole } from '@/auth/guards';
import { noDemo } from '@/lib/demo-logins';
import { parseJsonBody } from '@/lib/api/parse-body';
import { recordAuditEvent } from '@/db/repositories/audit-events';
import { setEvidenceRoot } from '@/db/repositories/engagement-onboarding';
import { checkEvidenceRoot, findProjectEvidenceRoot, listEvidenceFolders } from '@/lib/onboarding/evidence/sharepoint';
import { EVIDENCE_STAFF, evidenceErrorResponse } from '../_respond';

type RouteContext = { params: Promise<{ id: string }> };

const ITEM_ID = /^[A-Za-z0-9!._-]{1,200}$/;

/**
 * GET /api/engagements/:id/evidence/root: the project's "Statutory Payments & Filings" folder,
 * found under its linked SharePoint client folder, or why it was not found. With `?folderId=`, the
 * folders inside that folder instead, for a person to pick the root by hand. Reads SharePoint with
 * the person's own Microsoft 365 connection; nothing is stored.
 */
export async function GET(request: Request, context: RouteContext) {
  const guard = await requireAnyRole(...EVIDENCE_STAFF);
  if (guard.ok === false) return NextResponse.json({ error: guard.error }, { status: guard.status });
  const { id } = await context.params;
  const folderId = new URL(request.url).searchParams.get('folderId');
  try {
    if (folderId) {
      if (!ITEM_ID.test(folderId)) return NextResponse.json({ error: 'invalid_folder' }, { status: 400 });
      return NextResponse.json({ folders: await listEvidenceFolders(guard.ctx, id, folderId) });
    }
    return NextResponse.json({ finding: await findProjectEvidenceRoot(guard.ctx, id) });
  } catch (err) {
    return evidenceErrorResponse(err, 'evidence_root_failed', guard.ctx);
  }
}

const postSchema = z.union([
  z.object({ auto: z.literal(true) }),
  z.object({ itemId: z.string().trim().regex(ITEM_ID, 'invalid_folder'), path: z.string().trim().max(1000).nullable().optional() }),
]);

/**
 * POST /api/engagements/:id/evidence/root: stores the folder the evidence crawl reads.
 * `{ auto: true }` keeps the folder found under the client folder; `{ itemId, path }` keeps a
 * folder the person picked, after checking it is a folder in the firm's client library.
 */
export async function POST(request: Request, context: RouteContext) {
  const guard = noDemo(await requireAnyRole(...EVIDENCE_STAFF));
  if (guard.ok === false) return NextResponse.json({ error: guard.error }, { status: guard.status });
  const [body, { id }] = await Promise.all([parseJsonBody(request, postSchema), context.params]);
  if (body.ok === false) return NextResponse.json({ error: body.error }, { status: body.status });
  try {
    let root: { driveId: string; itemId: string; path: string };
    if ('auto' in body.data) {
      const finding = await findProjectEvidenceRoot(guard.ctx, id);
      if (finding.kind !== 'found') return NextResponse.json({ error: finding.note, finding }, { status: 409 });
      root = { driveId: finding.root.driveId, itemId: finding.root.itemId, path: finding.root.path };
    } else {
      root = await checkEvidenceRoot(guard.ctx, id, { itemId: body.data.itemId, path: body.data.path ?? null });
    }
    const onboarding = await setEvidenceRoot(guard.ctx, id, root);
    await recordAuditEvent(guard.ctx, {
      engagementId: onboarding.engagementId,
      action: 'onboarding.evidence.root',
      summary: `Onboarding evidence folder set to ${root.path}`,
      metadata: { auto: 'auto' in body.data },
    });
    return NextResponse.json({ root, onboarding });
  } catch (err) {
    if (err instanceof Error && err.message === 'onboarding_not_started') {
      return NextResponse.json({ error: 'Apply the start point first.' }, { status: 409 });
    }
    return evidenceErrorResponse(err, 'evidence_root_failed', guard.ctx);
  }
}
