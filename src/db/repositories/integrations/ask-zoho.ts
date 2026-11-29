import 'server-only';
import { and, eq, inArray } from 'drizzle-orm';
import { db } from '@/db/client';
import { integrationLinks, type ZohoApp } from '@/db/schema-integrations';
import type { AuthContext } from '@/auth/guards';
import { assertEngagementAccess } from '@/db/repositories/engagements';
import { isFirmWideAdmin } from '@/lib/auth';
import type { ZohoConn } from '@/lib/integrations/zoho/types';
import { connFor, systemConnectionById, systemFirmConnection } from './connections';
import { mappedOrgForEngagement } from './hub';

/**
 * Ask VCFO's read of Zoho (MEMORY-AND-AGENTS-PLAN Phase 3). It answers which organisation a read
 * tool may call and hands back the connection for the read-only readers in
 * `src/lib/integrations/zoho/`. It writes nothing except the token refresh the readers already do.
 *
 * Scope follows the existing Zoho screens:
 *  - the firm's own Books (or Invoice) organisation, the invoices the firm raised: firm-wide admins
 *    only, as on Firm settings > Integrations;
 *  - a client's own Books, Invoice or Payroll organisation mapped to an engagement: staff who can
 *    reach that engagement (`mappedOrgForEngagement`), as a module's Sync from Zoho;
 *  - clients, developers and partners: never.
 * A missing connection, a refused sign-in or an unmapped client is an answer, never a throw.
 */

export type ZohoAskRefusal = 'not_connected' | 'needs_reconnect' | 'not_permitted' | 'not_mapped' | 'no_client';

export type ZohoAskOrg =
  | {
      status: 'ok';
      conn: ZohoConn;
      app: ZohoApp;
      orgId: string;
      orgName: string;
      /** The firm's books, or a client's own. */
      books: 'firm' | 'client';
      /** Firm books asked about one client: the Zoho customers mapped to it (may be empty). */
      customerIds: string[] | null;
      /** The client's name, for a name match when no customer is mapped yet. */
      companyName: string | null;
    }
  | { status: ZohoAskRefusal };

const BOOKS_APPS: ZohoApp[] = ['books', 'invoice'];

function blocked(ctx: AuthContext): boolean {
  return ctx.role === 'client' || ctx.role === 'developer' || ctx.role === 'partner';
}

async function liveConnection(): Promise<{ status: 'ok'; conn: ZohoConn; id: string } | { status: 'not_connected' | 'needs_reconnect' }> {
  const row = await systemFirmConnection('zoho');
  if (!row) return { status: 'not_connected' };
  if (row.status === 'error') return { status: 'needs_reconnect' };
  return { status: 'ok', conn: connFor(row), id: row.id };
}

/** The firm's Books (or Invoice) organisation, and the customers mapped to one client in it. */
async function firmOrg(ctx: AuthContext, engagementId: string | null): Promise<ZohoAskOrg> {
  if (!isFirmWideAdmin(ctx.role)) return { status: 'not_permitted' };
  const live = await liveConnection();
  if (live.status !== 'ok') return live;
  const orgs = await db
    .select({ app: integrationLinks.app, externalId: integrationLinks.externalId, name: integrationLinks.externalName })
    .from(integrationLinks)
    .where(
      and(
        eq(integrationLinks.connectionId, live.id),
        eq(integrationLinks.externalType, 'org'),
        eq(integrationLinks.vcfoType, 'firm'),
        eq(integrationLinks.status, 'mapped'),
        inArray(integrationLinks.app, BOOKS_APPS),
      ),
    );
  const org = orgs.find((o) => o.app === 'books') ?? orgs[0];
  if (!org) return { status: 'not_mapped' };

  let customerIds: string[] | null = null;
  let companyName: string | null = null;
  if (engagementId) {
    const access = await assertEngagementAccess(ctx, engagementId);
    if (!access.ok) return { status: 'no_client' };
    companyName = access.row.companyName;
    const customers = await db
      .select({ externalId: integrationLinks.externalId })
      .from(integrationLinks)
      .where(
        and(
          eq(integrationLinks.connectionId, live.id),
          eq(integrationLinks.app, org.app),
          eq(integrationLinks.externalType, 'customer'),
          eq(integrationLinks.externalOrgId, org.externalId),
          eq(integrationLinks.vcfoType, 'engagement'),
          eq(integrationLinks.vcfoId, access.dbId),
          eq(integrationLinks.status, 'mapped'),
        ),
      );
    customerIds = customers.map((c) => c.externalId);
  }
  return { status: 'ok', conn: live.conn, app: org.app, orgId: org.externalId, orgName: org.name, books: 'firm', customerIds, companyName };
}

/** The client's own organisation of one app family, mapped to the engagement. */
async function clientOrg(ctx: AuthContext, engagementId: string | null, apps: ZohoApp[]): Promise<ZohoAskOrg> {
  if (!engagementId) return { status: 'no_client' };
  const live = await liveConnection();
  if (live.status !== 'ok') return live;
  const access = await assertEngagementAccess(ctx, engagementId);
  if (!access.ok) return { status: 'no_client' };
  for (const app of apps) {
    const mapped = await mappedOrgForEngagement(ctx, access.dbId, app);
    if (!mapped) continue;
    const row = mapped.connectionId === live.id ? null : await systemConnectionById(mapped.connectionId);
    if (row && (row.revokedAt || row.status === 'error')) return { status: 'needs_reconnect' };
    return {
      status: 'ok',
      conn: row ? connFor(row) : live.conn,
      app,
      orgId: mapped.externalOrgId,
      orgName: mapped.name,
      books: 'client',
      customerIds: null,
      companyName: access.row.companyName,
    };
  }
  return { status: 'not_mapped' };
}

/**
 * Which Zoho organisation an Ask read may call. `family` is `books` (Books, then Invoice) or
 * `payroll`. Payroll is always the client's own organisation.
 */
export async function zohoOrgForAsk(
  ctx: AuthContext,
  input: { family: 'books' | 'payroll'; books: 'firm' | 'client'; engagementId?: string | null },
): Promise<ZohoAskOrg> {
  if (blocked(ctx)) return { status: 'not_permitted' };
  const engagementId = input.engagementId?.trim() || null;
  try {
    if (input.family === 'payroll') return await clientOrg(ctx, engagementId, ['payroll']);
    if (input.books === 'firm') return await firmOrg(ctx, engagementId);
    return await clientOrg(ctx, engagementId, BOOKS_APPS);
  } catch (error) {
    // `mappedOrgForEngagement` refuses a role with a throw; Ask turns it into an answer.
    if ((error as { status?: number }).status === 403) return { status: 'not_permitted' };
    throw error;
  }
}
