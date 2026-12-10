// MUST be '@/auth/edge', not '@/auth/config'. The edge wrapper has no
// providers and no database access, which is all a request-path guard needs.
// '@/auth/config' would pull bcrypt and the pg pool into every guarded request.
import { auth } from '@/auth/edge';
import { NextResponse } from 'next/server';
import { proxyRedirect } from '@/lib/proxy-routes';

/**
 * Route protection and role-home redirects. The rules live in `src/lib/proxy-routes.ts` (with
 * tests); in short:
 *
 *   - signed out on /app/* or /receivables/manager -> /login?next=...
 *   - signed out on a client partner page (/receivables*) -> /receivables/login?next=...
 *     (/receivables/login and /receivables/set-password stay public)
 *   - signed in on / or /login -> role home
 *   - a client partner is kept out of /app and /receivables/manager
 *   - cross-role guard: the /app URL segment must match the session role
 *     (super_admin may enter every segment for bird's-eye review)
 *   - a person who must change the password -> /change-password?next=... from every page
 */
export default auth((req) => {
  const { nextUrl } = req;
  const session = req.auth;
  const user = session?.user as { role?: string; mustChangePassword?: boolean } | undefined;
  const role = user?.role;

  const target = proxyRedirect(nextUrl.pathname, nextUrl.search, role, {
    mustChangePassword: user?.mustChangePassword === true,
  });
  if (target) return NextResponse.redirect(new URL(target, nextUrl));
  return NextResponse.next();
});

/**
 * Every page, so a person who must change the password (audit I-058) cannot open any page
 * before they do. API routes are left out: `src/auth/guards.ts` answers them with 403
 * `password_change_required`. Next.js assets and files with an extension (images, .docx
 * templates) are left out too.
 */
export const config = {
  matcher: ['/((?!api/|_next/static|_next/image|.*\\.[A-Za-z0-9]+$).*)'],
};
