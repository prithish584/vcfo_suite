import { NextResponse } from 'next/server';
import { applyUpload } from '@/db/repositories/mis';
import { denied, guardMis, misError, type RouteContext } from '../../../_respond';

/** POST /api/mis/uploads/:id/apply — make the upload the month's file of its kind. */
export async function POST(_request: Request, context: RouteContext) {
  const guard = await guardMis();
  if (guard.ok === false) return denied(guard);
  const { id } = await context.params;
  try {
    return NextResponse.json({ upload: await applyUpload(guard.ctx, id) });
  } catch (e) {
    return misError(e);
  }
}
