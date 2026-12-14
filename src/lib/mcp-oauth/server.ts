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

export interface LinkWho {
  /**
   * True on the sign-in path, where the person signs in with their own VCFO Suite login: a client
   * may then connect too, and reads only what their own portal shows. The shared key stays staff only.
   */
  clients?: boolean;
}

/**
 * True when this person may use the MCP link: active staff with Ask VCFO, or (on the sign-in path)
 * a client login with its client. Never a partner, developer, demo login or a view-as session.
 */
export function mayUseLink(ctx: AuthContext | null, who: LinkWho = {}): ctx is AuthContext {
  if (!ctx || ctx.demo || ctx.viewAs) return false;
  if (isStaffRole(ctx.role)) return can(ctx, LINK_ACCESS_KEY);
  return who.clients === true && ctx.role === 'client' && !!ctx.clientId;
}

export function mcpOAuthConfig(): McpOAuthConfig {
  return readMcpOAuthConfig(process.env, siteUrl());
}

export function mcpKeyring(): Keyring {
  return keyringOf(authSecrets());
}

/** The context of a person the link may act as, read now; with `sid` the device row must be live. */
export async function linkContext(userId: string, sid?: string, who: LinkWho = {}): Promise<AuthContext | null> {
  const ctx = await systemTokenContext(userId, sid);
  return mayUseLink(ctx, who) ? ctx : null;
}

/** The sign-in path: the person's own login, so a client may connect too. */
const SIGNED_IN: LinkWho = { clients: true };

export function tokenPorts(nowS = Math.floor(Date.now() / 1000)): TokenPorts {
  return {
    ring: mcpKeyring(),
    config: mcpOAuthConfig(),
    nowS,
    async person(userId, sid): Promise<TokenPerson | null> {
      const ctx = await linkContext(userId, sid, SIGNED_IN);
      return ctx ? { userId: ctx.userId, email: ctx.email, name: ctx.name } : null;
    },
    createSession: (userId, clientName) => systemCreateUserSession({ userId, userAgent: `MCP connector: ${clientName}` }),
    async connected(person, clientName) {
      const ctx = await linkContext(person.userId, undefined, SIGNED_IN);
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
  return grant ? linkContext(grant.userId, grant.sid, SIGNED_IN) : null;
}
