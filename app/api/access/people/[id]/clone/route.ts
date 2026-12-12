import { NextResponse } from 'next/server';
import { z } from 'zod';
import { clearGuardLookups, requireAdmin } from '@/auth/guards';
import { noDemo } from '@/lib/demo-logins';
import { parseJsonBody } from '@/lib/api/parse-body';
import { clonePersonAccess } from '@/db/repositories/access';
import { accessErrorResponse, guardResponse } from '../../../_respond';

type Ctx = { params: Promise<{ id: string }> };

const bodySchema = z.object({ fromUserId: z.string().uuid() });

/**
 * POST /api/access/people/[id]/clone — copy another person's role, boxes and client limit to this
 * person in one step (roles plus). A firm admin's copy waits for the super admin like any change.
 */
export async function POST(request: Request, ctx: Ctx) {
  const g = noDemo(await requireAdmin());
  if (g.ok === false) return guardResponse(g);
  const id = z.string().uuid().safeParse((await ctx.params).id);
  if (!id.success) return NextResponse.json({ ok: false, error: 'bad_id' }, { status: 400 });
  const body = await parseJsonBody(request, bodySchema);
  if (body.ok === false) return NextResponse.json({ ok: false, error: body.error }, { status: body.status });
  try {
    const access = await clonePersonAccess(g.ctx, id.data, body.data.fromUserId);
    clearGuardLookups();
    return NextResponse.json({ ok: true, access });
  } catch (err) {
    return accessErrorResponse(err, 'access_clone_failed');
  }
}
