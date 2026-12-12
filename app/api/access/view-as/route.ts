import { NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { z } from 'zod';
import { requireRealAdmin } from '@/auth/guards';
import { noDemo } from '@/lib/demo-logins';
import { parseJsonBody } from '@/lib/api/parse-body';
import { getStaffPersonCard, startViewAs, stopViewAs } from '@/db/repositories/access';
import { VIEW_AS_COOKIE, readViewAsPayload } from '@/lib/access/view-as-cookie';
import { signViewAs, verifyViewAs } from '@/lib/access/view-as';
import { accessErrorResponse, guardResponse } from '../_respond';

/**
 * View as a user (roles plus, owner Q4). A firm admin sees the app as one staff person sees it:
 * their clients and their modules, read only. Every route here runs as the admin themselves
 * (`requireRealAdmin`), so a view can always be read and stopped.
 *
 *   GET    — the view now on, or `{ active: false }`.
 *   POST   — start viewing as `userId` (audited); sets a signed, httpOnly cookie for 30 minutes.
 *   DELETE — stop (audited) and clear the cookie.
 */

const startSchema = z.object({ userId: z.string().uuid() });

const NO_STORE = { 'cache-control': 'no-store' };

export async function GET() {
  const g = await requireRealAdmin();
  if (g.ok === false) return guardResponse(g);
  const raw = (await cookies()).get(VIEW_AS_COOKIE)?.value;
  const p = raw ? verifyViewAs(raw, { id: g.ctx.userId, role: g.ctx.role }) : null;
  if (!p) return NextResponse.json({ active: false }, { headers: NO_STORE });
  const person = await getStaffPersonCard(g.ctx, p.t);
  if (!person || person.role !== p.r) return NextResponse.json({ active: false }, { headers: NO_STORE });
  return NextResponse.json(
    { active: true, target: person, by: { id: g.ctx.userId, name: g.ctx.name }, expiresAt: new Date(p.e).toISOString() },
    { headers: NO_STORE },
  );
}

export async function POST(request: Request) {
  const g = noDemo(await requireRealAdmin());
  if (g.ok === false) return guardResponse(g);
  const body = await parseJsonBody(request, startSchema);
  if (body.ok === false) return NextResponse.json({ ok: false, error: body.error }, { status: body.status });
  try {
    const target = await startViewAs(g.ctx, body.data.userId);
    const { value, expiresAt } = signViewAs({ by: g.ctx.userId, target: target.userId, role: target.role });
    const res = NextResponse.json({ ok: true, target, expiresAt: new Date(expiresAt).toISOString() });
    res.cookies.set(VIEW_AS_COOKIE, value, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      expires: new Date(expiresAt),
    });
    return res;
  } catch (err) {
    return accessErrorResponse(err, 'view_as_failed');
  }
}

export async function DELETE() {
  const g = await requireRealAdmin();
  if (g.ok === false) return guardResponse(g);
  const raw = (await cookies()).get(VIEW_AS_COOKIE)?.value;
  if (raw) await stopViewAs(g.ctx, readViewAsPayload(raw)?.t ?? null);
  const res = NextResponse.json({ ok: true });
  res.cookies.set(VIEW_AS_COOKIE, '', { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: 0 });
  return res;
}
