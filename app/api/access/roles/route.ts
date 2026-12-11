import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAdmin } from '@/auth/guards';
import { noDemo } from '@/lib/demo-logins';
import { parseJsonBody } from '@/lib/api/parse-body';
import { createAccessRole, listAccessRoles } from '@/db/repositories/access';
import { accessErrorResponse, guardResponse } from '../_respond';

const createSchema = z.object({
  name: z.string().trim().min(2).max(60),
  description: z.string().trim().max(200).nullish(),
  keys: z.array(z.string().max(60)).max(200),
});

/** GET /api/access/roles — every access role with its keys and how many people use it. */
export async function GET() {
  const g = await requireAdmin();
  if (g.ok === false) return guardResponse(g);
  try {
    return NextResponse.json({ ok: true, roles: await listAccessRoles(g.ctx) });
  } catch (err) {
    return accessErrorResponse(err, 'access_roles_failed');
  }
}

/** POST /api/access/roles — make a custom role from ticked boxes. */
export async function POST(request: Request) {
  const g = noDemo(await requireAdmin());
  if (g.ok === false) return guardResponse(g);
  const body = await parseJsonBody(request, createSchema);
  if (body.ok === false) return NextResponse.json({ ok: false, error: body.error }, { status: body.status });
  try {
    return NextResponse.json({ ok: true, role: await createAccessRole(g.ctx, body.data) }, { status: 201 });
  } catch (err) {
    return accessErrorResponse(err, 'access_role_create_failed');
  }
}
