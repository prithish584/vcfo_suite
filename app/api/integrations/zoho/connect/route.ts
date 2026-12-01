import { NextResponse } from 'next/server';
import { requireStaff } from '@/auth/guards';
import { noDemo } from '@/lib/demo-logins';
import { createZohoState, zohoAuthorizeUrl, zohoConfigured } from '@/lib/integrations/zoho/oauth';

/**
 * GET /api/integrations/zoho/connect — start the firm's Zoho sign-in (docs/specs/integrations/ZOHO.md).
 * Any staff role (loop/DECISIONS.md #3); the callback writes the audit entry. The signed state rides
 * in an httpOnly cookie for 15 minutes. `?return=connections` brings the person back to
 * Settings > Connections instead of Firm settings.
 */
export async function GET(request: Request) {
  const guard = noDemo(await requireStaff());
  if (guard.ok === false) return NextResponse.json({ error: guard.error }, { status: guard.status });
  if (!zohoConfigured()) return NextResponse.json({ error: 'zoho_not_configured' }, { status: 503 });

  const state = createZohoState(guard.ctx.userId);
  const res = NextResponse.redirect(zohoAuthorizeUrl(state));
  res.cookies.set('vcfo_zoho_oauth', state, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 15 * 60,
  });
  if (new URL(request.url).searchParams.get('return') === 'connections') {
    res.cookies.set('vcfo_zoho_return', 'connections', { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: 15 * 60 });
  }
  return res;
}
