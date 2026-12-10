import { NextResponse } from 'next/server';
import { lastRecipients, listMisSends, misEmailTemplate } from '@/db/repositories/mis';
import { denied, guardMis, misError, type RouteContext } from '../../../_respond';

/** GET /api/mis/books/:id/sends — the Sent tab, "same as last time" and the client's saved email template for the compose dialog. */
export async function GET(_request: Request, context: RouteContext) {
  const guard = await guardMis();
  if (guard.ok === false) return denied(guard);
  const { id } = await context.params;
  try {
    const sends = await listMisSends(guard.ctx, id);
    return NextResponse.json({ sends, last: await lastRecipients(guard.ctx, id), template: await misEmailTemplate(guard.ctx, id) });
  } catch (e) {
    return misError(e);
  }
}
