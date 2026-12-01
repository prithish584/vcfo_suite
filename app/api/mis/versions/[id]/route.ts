import { NextResponse } from 'next/server';
import { getVersion } from '@/db/repositories/mis';
import { denied, guardMis, misError, type RouteContext } from '../../_respond';

/** GET /api/mis/versions/:id — one published version with its frozen snapshot. */
export async function GET(_request: Request, context: RouteContext) {
  const guard = await guardMis();
  if (guard.ok === false) return denied(guard);
  const { id } = await context.params;
  try {
    return NextResponse.json({ version: await getVersion(guard.ctx, id) });
  } catch (e) {
    return misError(e);
  }
}
