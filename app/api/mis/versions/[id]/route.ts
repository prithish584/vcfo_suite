import { NextResponse } from 'next/server';
import { getVersion } from '@/db/repositories/mis';
import { stripMisSnapshot } from '@/lib/access/fields';
import { denied, guardMis, misError, type RouteContext } from '../../_respond';

/** GET /api/mis/versions/:id — one published version with its frozen snapshot. */
export async function GET(_request: Request, context: RouteContext) {
  const guard = await guardMis();
  if (guard.ok === false) return denied(guard);
  const { id } = await context.params;
  try {
    const version = await getVersion(guard.ctx, id);
    // Field lock (docs/specs/access-control/ONE-APP.md): client profitability only with its box.
    return NextResponse.json({ version: version ? { ...version, snapshot: stripMisSnapshot(guard.ctx, version.snapshot) } : version });
  } catch (e) {
    return misError(e);
  }
}
