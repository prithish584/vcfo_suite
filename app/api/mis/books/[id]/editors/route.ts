import { NextResponse } from 'next/server';
import { z } from 'zod';
import { addEditor, removeEditor } from '@/db/repositories/mis';
import { body, denied, guardMis, misError, uuid, type RouteContext } from '../../../_respond';

/**
 * POST   /api/mis/books/:id/editors { userId } — name an extra editor (the manager or an admin).
 * DELETE /api/mis/books/:id/editors?user=… — remove one.
 */
export async function POST(request: Request, context: RouteContext) {
  const guard = await guardMis();
  if (guard.ok === false) return denied(guard);
  const { id } = await context.params;
  try {
    const { userId } = await body(request, z.object({ userId: uuid }));
    await addEditor(guard.ctx, id, userId);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return misError(e);
  }
}

export async function DELETE(request: Request, context: RouteContext) {
  const guard = await guardMis();
  if (guard.ok === false) return denied(guard);
  const { id } = await context.params;
  try {
    await removeEditor(guard.ctx, id, uuid.parse(new URL(request.url).searchParams.get('user') ?? ''));
    return NextResponse.json({ ok: true });
  } catch (e) {
    return misError(e);
  }
}
