import { NextResponse } from 'next/server';
import { z } from 'zod';
import { clearGuardLookups, requireAdmin } from '@/auth/guards';
import { noDemo } from '@/lib/demo-logins';
import { parseJsonBody } from '@/lib/api/parse-body';
import { getPersonAccess, setPersonAccess } from '@/db/repositories/access';
import { accessErrorResponse, guardResponse } from '../../_respond';

type Ctx = { params: Promise<{ id: string }> };

const putSchema = z.object({
  accessRoleId: z.string().uuid(),
  keys: z.array(z.string().max(60)).max(200).optional(),
  /** Roles plus: engagement ids to limit to; null clears the limit; absent keeps it. */
  clientIds: z.array(z.string().uuid()).max(500).nullable().optional(),
});

const idSchema = z.string().uuid();

/** GET /api/access/people/[id] — one person's role, own boxes and final keys. */
export async function GET(_request: Request, ctx: Ctx) {
  const g = await requireAdmin();
  if (g.ok === false) return guardResponse(g);
  const id = idSchema.safeParse((await ctx.params).id);
  if (!id.success) return NextResponse.json({ ok: false, error: 'bad_id' }, { status: 400 });
  try {
    return NextResponse.json({ ok: true, access: await getPersonAccess(g.ctx, id.data) });
  } catch (err) {
    return accessErrorResponse(err, 'person_access_failed');
  }
}

/**
 * PUT /api/access/people/[id] — set a person's access role, their exact boxes and their client
 * limit. The super admin's change applies at once; a firm admin's waits for the super admin and
 * comes back with `access.pending` set.
 */
export async function PUT(request: Request, ctx: Ctx) {
  const g = noDemo(await requireAdmin());
  if (g.ok === false) return guardResponse(g);
  const id = idSchema.safeParse((await ctx.params).id);
  if (!id.success) return NextResponse.json({ ok: false, error: 'bad_id' }, { status: 400 });
  const body = await parseJsonBody(request, putSchema);
  if (body.ok === false) return NextResponse.json({ ok: false, error: body.error }, { status: body.status });
  try {
    const access = await setPersonAccess(g.ctx, id.data, body.data);
    // This instance forgets its cached lookups so the change applies on the next request here.
    clearGuardLookups();
    return NextResponse.json({ ok: true, access });
  } catch (err) {
    return accessErrorResponse(err, 'person_access_failed');
  }
}
