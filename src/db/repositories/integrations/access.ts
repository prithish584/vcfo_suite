import type { AuthContext } from '@/auth/guards';

/**
 * Who may touch the integrations hub (docs/specs/integrations/ZOHO.md):
 *  - the firm connection, its organisations, links and jobs: any staff role (owner decision of
 *    1 Dec 2026, loop/DECISIONS.md #3); each connect and disconnect is in the audit log;
 *  - a module reading the Zoho org mapped to one client: staff who can reach that engagement
 *    (`assertEngagementAccess`); clients, developers and partners never (no portal connect in Z1).
 */
export class IntegrationAccessError extends Error {
  readonly status = 403;
  constructor(message = 'not permitted') {
    super(message);
    this.name = 'IntegrationAccessError';
  }
}

/** Any staff role. Clients, developers and partners are refused before any query. */
export function assertIntegrationStaff(ctx: AuthContext): void {
  if (ctx.role === 'client' || ctx.role === 'developer' || ctx.role === 'partner') throw new IntegrationAccessError();
}
