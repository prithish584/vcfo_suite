import type { NextAuthConfig } from 'next-auth';
import { authSecrets } from '@/auth/secrets';

/**
 * EDGE-SAFE Auth.js config: session strategy, pages, and the JWT/session
 * callbacks. Deliberately contains NO providers, because our only provider
 * needs bcrypt and the Postgres pool — both Node-only.
 *
 * >>> Do not import `@/db/*`, `bcryptjs`, or anything Node-only here. <<<
 * This module is bundled into the Edge middleware. Pulling a Node built-in in
 * (even transitively) fails at runtime with:
 *   "Failed to load external module node:util/types: Native module not found"
 *
 * Why this split works: with `strategy: 'jwt'` the middleware only has to
 * VERIFY a signed token using AUTH_SECRET — it never reads the database. The
 * callbacks below must live here rather than in the Node config, so the role
 * and scoping ids are present on `req.auth` when middleware does its role
 * routing.
 *
 * ROTATION (M7): `secret` is AUTH_SECRET and, when set, AUTH_SECRET_PREVIOUS
 * (src/auth/secrets.ts). New tokens are signed with AUTH_SECRET; tokens signed
 * with the previous secret still verify, so a rotation signs nobody out.
 */
export const authConfigBase = {
  secret: authSecrets(),
  session: { strategy: 'jwt' },
  trustHost: true,
  pages: {
    signIn: '/login',
  },
  providers: [], // supplied by src/auth/config.ts (Node runtime only)
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.role = (user as { role?: string }).role;
        token.internId = (user as { internId?: string }).internId;
        token.clientId = (user as { clientId?: string }).clientId;
        if ((user as { demo?: boolean }).demo === true) token.demo = true;
        token.mustChangePassword = (user as { mustChangePassword?: boolean }).mustChangePassword === true;
      }
      return token;
    },
    async session({ session, token }) {
      // Edge + Node: no role means signed-out (stale JWT after reseed/delete).
      if (!token?.sub || !token.role) {
        return { ...session, user: undefined as unknown as typeof session.user };
      }
      if (session.user) {
        session.user.id = token.sub as string;
        (session.user as { role?: string }).role = token.role as string;
        (session.user as { internId?: string }).internId = token.internId as
          | string
          | undefined;
        (session.user as { clientId?: string }).clientId = token.clientId as
          | string
          | undefined;
        (session.user as { demo?: boolean }).demo = token.demo === true ? true : undefined;
        // Audit I-058: the proxy reads this to send the person to /change-password.
        (session.user as { mustChangePassword?: boolean }).mustChangePassword =
          token.mustChangePassword === true ? true : undefined;
      }
      return session;
    },
  },
} satisfies NextAuthConfig;
