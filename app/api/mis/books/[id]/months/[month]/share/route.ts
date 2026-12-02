import { NextResponse } from 'next/server';
import { createShareLink, getShareLink, revokeShareLink } from '@/db/repositories/mis';
import { denied, guardMis, misError, month, type RouteContext } from '../../../../../_respond';

/**
 * The month's share link (src/db/repositories/mis/share.ts), for anyone who can open the book:
 * GET    …/share — `{ link }`, the live link or null.
 * POST   …/share — makes a new link (revoking the old); 409 `not_published` until the month is exported.
 * DELETE …/share — stops the link working.
 */
type Ctx = RouteContext<{ id: string; month: string }>;

export async function GET(_request: Request, context: Ctx) {
  const guard = await guardMis();
  if (guard.ok === false) return denied(guard);
  const { id, month: m } = await context.params;
  try {
    return NextResponse.json({ link: await getShareLink(guard.ctx, id, month.parse(m)) });
  } catch (e) {
    return misError(e);
  }
}

export async function POST(_request: Request, context: Ctx) {
  const guard = await guardMis();
  if (guard.ok === false) return denied(guard);
  const { id, month: m } = await context.params;
  try {
    return NextResponse.json({ link: await createShareLink(guard.ctx, id, month.parse(m)) }, { status: 201 });
  } catch (e) {
    return misError(e);
  }
}

export async function DELETE(_request: Request, context: Ctx) {
  const guard = await guardMis();
  if (guard.ok === false) return denied(guard);
  const { id, month: m } = await context.params;
  try {
    await revokeShareLink(guard.ctx, id, month.parse(m));
    return NextResponse.json({ ok: true });
  } catch (e) {
    return misError(e);
  }
}
