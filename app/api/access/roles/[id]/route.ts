import { NextResponse } from 'next/server';
import { z } from 'zod';
import { clearGuardLookups, requireAdmin } from '@/auth/guards';
import { noDemo } from '@/lib/demo-logins';
import { parseJsonBody } from '@/lib/api/parse-body';
import { deleteAccessRole, updateAccessRole } from '@/db/repositories/access';
import { accessErrorResponse, guardResponse } from '../../_respond';

type Ctx = { params: Promise<{ id: string }> };

const patchSchema = z.object({
  name: z.string().trim().min(2).max(60).optional(),
  description: z.string().trim().max(200).nullish(),
  keys: z.array(z.string().max(60)).max(200).optional(),
});

const idSchema = z.string().uuid();

/** PATCH /api/access/roles/[id] — rename a custom role or change any role's boxes. */
export async function PATCH(request: Request, ctx: Ctx) {
  const g = noDemo(await requireAdmin());
  if (g.ok === false) return guardResponse(g);
  const id = idSchema.safeParse((await ctx.params).id);
  if (!id.success) return NextResponse.json({ ok: false, error: 'bad_id' }, { status: 400 });
  const body = await parseJsonBody(request, patchSchema);
  if (body.ok === false) return NextResponse.json({ ok: false, error: body.error }, { status: body.status });
  try {
    const role = await updateAccessRole(g.ctx, id.data, body.data);
    clearGuardLookups();
    return NextResponse.json({ ok: true, role });
  } catch (err) {
    return accessErrorResponse(err, 'access_role_update_failed');
  }
}

const moveSchema = z.union([z.literal('default'), z.string().uuid()]);

/**
 * DELETE /api/access/roles/[id] — delete a custom profile. `?moveTo=<profile id>` or
 * `?moveTo=default` moves its people first (super admin only); without it the profile must be unused.
 */
export async function DELETE(request: Request, ctx: Ctx) {
  const g = noDemo(await requireAdmin());
  if (g.ok === false) return guardResponse(g);
  const id = idSchema.safeParse((await ctx.params).id);
  if (!id.success) return NextResponse.json({ ok: false, error: 'bad_id' }, { status: 400 });
  const rawMove = new URL(request.url).searchParams.get('moveTo');
  const move = rawMove === null ? null : moveSchema.safeParse(rawMove);
  if (move && !move.success) return NextResponse.json({ ok: false, error: 'bad_move_to' }, { status: 400 });
  try {
    const { moved } = await deleteAccessRole(g.ctx, id.data, { moveTo: move ? move.data : null });
    clearGuardLookups();
    return NextResponse.json({ ok: true, moved });
  } catch (err) {
    return accessErrorResponse(err, 'access_role_delete_failed');
  }
}
