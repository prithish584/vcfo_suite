import { NextResponse } from 'next/server';

import { requireAnyRole } from '@/auth/guards';
import { assertEngagementBoardResolutionAccess } from '@/lib/api/board-resolution-access';
import { checklistStateFromRow } from '@/db/repositories/engagements';
import { isShareDoc, shareDocDocx, shareDocFilename, shareFactsFromState } from '@/lib/share-docs/share-docs';

type RouteContext = { params: Promise<{ id: string }> };

/**
 * GET ?doc=sh-1|fcgpr-cs-certificate|fcgpr-declaration|sh-4[&n=1]: a Word draft for the Share
 * certificates, FC-GPR or Share transfer step. `n` picks the transfer for SH-4 (1-based). Staff only.
 */
export async function GET(request: Request, context: RouteContext) {
  const auth = await requireAnyRole('admin', 'manager', 'intern');
  if (auth.ok === false) {
    return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
  }

  const url = new URL(request.url);
  const doc = url.searchParams.get('doc');
  if (!isShareDoc(doc)) {
    return NextResponse.json(
      { ok: false, error: 'Query param doc=sh-1|fcgpr-cs-certificate|fcgpr-declaration|sh-4 is required.' },
      { status: 400 },
    );
  }

  const { id } = await context.params;
  const access = await assertEngagementBoardResolutionAccess(auth.ctx, id);
  if (access.notFound) return NextResponse.json({ ok: false, error: 'not_found' }, { status: 404 });
  if (access.forbidden || !access.row) return NextResponse.json({ ok: false, error: 'forbidden' }, { status: 403 });

  const row = access.row;
  const facts = shareFactsFromState(checklistStateFromRow(row), {
    companyName: row.companyName,
    incorporationDate: row.incorporationDate ? String(row.incorporationDate) : null,
    parentEntityName: row.parentEntityName,
    parentEntityAddress: row.parentEntityAddress,
    parentEntityRegistrationNumber: row.parentEntityRegistrationNumber,
  });

  const index = Math.max(0, Number(url.searchParams.get('n') ?? '1') - 1 || 0);
  if (doc === 'sh-4' && !facts.transfers[index]) {
    return NextResponse.json({ ok: false, error: 'No such transfer on the Share transfer step.' }, { status: 404 });
  }

  return new NextResponse(new Uint8Array(shareDocDocx(doc, facts, index)), {
    status: 200,
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'Content-Disposition': `attachment; filename="${shareDocFilename(doc, facts.companyName, index)}"`,
      'Cache-Control': 'private, no-store, max-age=0, must-revalidate',
    },
  });
}
