import { NextResponse } from 'next/server';
import { z } from 'zod';
import { addMisTeamMember, listMisTeam, removeMisTeamMember } from '@/db/repositories/mis';
import { body, denied, guardMis, misError, uuid } from '../_respond';

/**
 * GET    /api/mis/team — the MIS team (firm-wide admins only).
 * POST   /api/mis/team { email } — add a staff member: they then manage every MIS book.
 *        400 `no_account` when nobody signs in with that email, `not_staff` for a client.
 * DELETE /api/mis/team?user=<id> — remove one.
 */
export async function GET() {
  const guard = await guardMis();
  if (guard.ok === false) return denied(guard);
  try {
    return NextResponse.json({ members: await listMisTeam(guard.ctx) });
  } catch (e) {
    return misError(e);
  }
}

export async function POST(request: Request) {
  const guard = await guardMis();
  if (guard.ok === false) return denied(guard);
  try {
    const { email } = await body(request, z.object({ email: z.string().max(200) }));
    return NextResponse.json({ member: await addMisTeamMember(guard.ctx, email) }, { status: 201 });
  } catch (e) {
    return misError(e);
  }
}

export async function DELETE(request: Request) {
  const guard = await guardMis();
  if (guard.ok === false) return denied(guard);
  try {
    await removeMisTeamMember(guard.ctx, uuid.parse(new URL(request.url).searchParams.get('user') ?? ''));
    return NextResponse.json({ ok: true });
  } catch (e) {
    return misError(e);
  }
}
