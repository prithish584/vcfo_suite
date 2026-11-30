import { NextResponse } from 'next/server';
import { discardUpload } from '@/db/repositories/mis';
import { denied, guardMis, misError, type RouteContext } from '../../_respond';

/** DELETE /api/mis/uploads/:id — set an upload aside (the file and rows are kept). */
export async function DELETE(_request: Request, context: RouteContext) {
  const guard = await guardMis();
  if (guard.ok === false) return denied(guard);
  const { id } = await context.params;
  try {
    await discardUpload(guard.ctx, id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return misError(e);
  }
}
