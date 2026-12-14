import { NextResponse } from 'next/server';

import { requireAnyRole } from '@/auth/guards';
import { assertEngagementBoardResolutionAccess } from '@/lib/api/board-resolution-access';
import { checklistStateFromRow } from '@/db/repositories/engagements';
import {
  isNomineeForm,
  nomineeDeclarationDocx,
  nomineeDeclarationFilename,
  nomineeFactsFromState,
} from '@/lib/nominee/nominee-declarations';

type RouteContext = { params: Promise<{ id: string }> };

/**
 * GET ?form=mgt-4|mgt-5: the draft MGT-4 or MGT-5 Word file for the Nominee shareholder step.
 * Both are offline forms that are signed and attached to MGT-6 on the MCA portal; staff only.
 */
export async function GET(request: Request, context: RouteContext) {
  const auth = await requireAnyRole('admin', 'manager', 'intern');
  if (auth.ok === false) {
    return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
  }

  const form = new URL(request.url).searchParams.get('form');
  if (!isNomineeForm(form)) {
    return NextResponse.json({ ok: false, error: 'Query param form=mgt-4|mgt-5 is required.' }, { status: 400 });
  }

  const { id } = await context.params;
  const access = await assertEngagementBoardResolutionAccess(auth.ctx, id);
  if (access.notFound) return NextResponse.json({ ok: false, error: 'not_found' }, { status: 404 });
  if (access.forbidden || !access.row) return NextResponse.json({ ok: false, error: 'forbidden' }, { status: 403 });

  const row = access.row;
  const facts = nomineeFactsFromState(checklistStateFromRow(row), {
    companyName: row.companyName,
    parentEntityName: row.parentEntityName,
    parentEntityAddress: row.parentEntityAddress,
    parentEntityRegistrationNumber: row.parentEntityRegistrationNumber,
  });

  return new NextResponse(new Uint8Array(nomineeDeclarationDocx(form, facts)), {
    status: 200,
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'Content-Disposition': `attachment; filename="${nomineeDeclarationFilename(form, facts.companyName)}"`,
      'Cache-Control': 'private, no-store, max-age=0, must-revalidate',
    },
  });
}
