import { NextResponse } from 'next/server';
import { z } from 'zod';
import { clearGuardLookups, requireSuperAdmin } from '@/auth/guards';
import { noDemo } from '@/lib/demo-logins';
import { parseJsonBody } from '@/lib/api/parse-body';
import { decideAccessChange } from '@/db/repositories/access';
import { accessErrorResponse, guardResponse } from '../../_respond';

type Ctx = { params: Promise<{ id: string }> };

const bodySchema = z.object({ decision: z.enum(['approve', 'reject']), note: z.string().max(500).nullable().optional() });

/** POST /api/access/changes/[id] — the super admin approves or rejects a waiting access change. */
export async function POST(request: Request, ctx: Ctx) {
  const g = noDemo(await requireSuperAdmin());
  if (g.ok === false) return guardResponse(g);
  const id = z.string().uuid().safeParse((await ctx.params).id);
  if (!id.success) return NextResponse.json({ ok: false, error: 'bad_id' }, { status: 400 });
  const body = await parseJsonBody(request, bodySchema);
  if (body.ok === false) return NextResponse.json({ ok: false, error: body.error }, { status: body.status });
  try {
    const change = await decideAccessChange(g.ctx, id.data, body.data.decision, body.data.note);
    clearGuardLookups();
    return NextResponse.json({ ok: true, change });
  } catch (err) {
    return accessErrorResponse(err, 'access_decision_failed');
  }
}
