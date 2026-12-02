import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getMisZoho, setMisZohoOrg } from '@/db/repositories/mis';
import { body, denied, guardMis, misError, type RouteContext } from '../../../_respond';

/**
 * GET /api/mis/books/:id/zoho — the book's "Sync from Zoho" state (MisZohoDto in src/lib/mis/wire.ts):
 *     whether Zoho is set up and connected, the chosen Zoho Books organisation, the firm's Books
 *     organisations to choose from, and whether the caller may choose.
 * PUT /api/mis/books/:id/zoho { orgId: string | null } — choose the organisation, or clear it with
 *     null. Whoever manages the book (403 `manager_only`); 409 `zoho_not_connected`; 400
 *     `unknown_zoho_org` when it is not one of the firm's Books organisations. Answers the new state.
 */
export async function GET(_request: Request, context: RouteContext) {
  const guard = await guardMis();
  if (guard.ok === false) return denied(guard);
  const { id } = await context.params;
  try {
    return NextResponse.json(await getMisZoho(guard.ctx, id));
  } catch (e) {
    return misError(e);
  }
}

const orgBody = z.object({ orgId: z.string().max(100, 'unknown_zoho_org').nullable() });

export async function PUT(request: Request, context: RouteContext) {
  const guard = await guardMis();
  if (guard.ok === false) return denied(guard);
  const { id } = await context.params;
  try {
    const { orgId } = await body(request, orgBody);
    return NextResponse.json(await setMisZohoOrg(guard.ctx, id, orgId));
  } catch (e) {
    return misError(e);
  }
}
