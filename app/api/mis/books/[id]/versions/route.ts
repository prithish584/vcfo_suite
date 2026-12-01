import { NextResponse } from 'next/server';
import { listVersions } from '@/db/repositories/mis';
import { denied, guardMis, misError, type RouteContext } from '../../../_respond';

/** GET /api/mis/books/:id/versions?month=YYYY-MM — the published versions, newest first. */
export async function GET(request: Request, context: RouteContext) {
  const guard = await guardMis();
  if (guard.ok === false) return denied(guard);
  const { id } = await context.params;
  try {
    const m = new URL(request.url).searchParams.get('month') ?? undefined;
    return NextResponse.json({ versions: await listVersions(guard.ctx, id, m) });
  } catch (e) {
    return misError(e);
  }
}
