import 'server-only';

import { authSecrets } from '@/auth/secrets';
import { systemTokenContext, type AuthContext } from '@/auth/guards';
import { recordAuditEvent } from '@/db/repositories/audit-events';
import { systemCreateUserSession } from '@/db/repositories/user-sessions';
import { can } from '@/lib/access/effective';
import { isStaffRole } from '@/lib/auth';
import { siteUrl } from '@/lib/site-url';
import { readMcpOAuthConfig, type McpOAuthConfig } from './config';
import { readAccessToken, type TokenPerson, type TokenPorts } from './grants';
import { keyringOf, type Keyring } from './jwt';

/** The Ask VCFO module key: the link serves Ask VCFO's tools, so it needs the same access. */
export const LINK_ACCESS_KEY = 'ask.view';

/** True when this person may use the MCP link: active staff (never a client, partner or developer) with Ask VCFO. */
export function mayUseLink(ctx: AuthContext | null): ctx is AuthContext {
  return !!ctx && isStaffRole(ctx.role) && !ctx.demo && !ctx.viewAs && can(ctx, LINK_ACCESS_KEY);
}

export function mcpOAuthConfig(): McpOAuthConfig {
  return readMcpOAuthConfig(process.env, siteUrl());
}

export function mcpKeyring(): Keyring {
  return keyringOf(authSecrets());
}

/** The context of a person the link may act as, read now; with `sid` the device row must be live. */
export async function linkContext(userId: string, sid?: string): Promise<AuthContext | null> {
  const ctx = await systemTokenContext(userId, sid);
  return mayUseLink(ctx) ? ctx : null;
}

export function tokenPorts(nowS = Math.floor(Date.now() / 1000)): TokenPorts {
  return {
    ring: mcpKeyring(),
    config: mcpOAuthConfig(),
    nowS,
    async person(userId, sid): Promise<TokenPerson | null> {
      const ctx = await linkContext(userId, sid);
      return ctx ? { userId: ctx.userId, email: ctx.email, name: ctx.name } : null;
    },
    createSession: (userId, clientName) => systemCreateUserSession({ userId, userAgent: `MCP connector: ${clientName}` }),
    async connected(person, clientName) {
      const ctx = await linkContext(person.userId);
      if (!ctx) return;
      await recordAuditEvent(ctx, {
        action: 'firm_os.mcp.connected',
        summary: `Connected ${clientName} to VCFO Suite`,
        metadata: { client: clientName, via: 'oauth' },
      });
    },
  };
}

/** The person a sign-in access token acts as, checked now (device row live, still allowed), or null. */
export async function accessTokenContext(token: string | null, nowS = Math.floor(Date.now() / 1000)): Promise<AuthContext | null> {
  const config = mcpOAuthConfig();
  if (config.off || !token || authSecrets().length === 0) return null;
  const grant = readAccessToken(mcpKeyring(), config, token, nowS);
  return grant ? linkContext(grant.userId, grant.sid) : null;
}
