import 'server-only';
import { randomUUID } from 'node:crypto';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { db } from '@/db/client';
import { integrationConnections } from '@/db/schema-integrations';
import type { AuthContext } from '@/auth/guards';
import { decryptSecrets, encryptSecrets } from '@/lib/credentials-crypto';
import { recordAuditEvent } from '@/db/repositories/audit-events';
import { assertIntegrationStaff } from './access';

/**
 * The firm's Zoho MCP hub connection (docs/specs/ask-general/SPEC.md, item 4.6). A staff member
 * pastes the server URL Zoho gives (it often carries the key in its path or query) and, when Zoho
 * gave one separately, a key. Both are sealed together with the credentials vault cipher
 * (`credentials-crypto.ts`, AES-256-GCM under CREDENTIALS_ENCRYPTION_KEY), bound to the row id, and
 * kept in `integration_connections` as provider 'zoho_mcp'. No migration: the row reuses the
 * Zoho columns; `accounts_server` and `api_domain` hold only the server's origin, for display.
 *
 * Any staff role may connect or disconnect it (DECISIONS #3), and each is audited. The plain URL
 * and key leave this file only through `readZohoMcpSecrets`, which the server-side MCP client calls.
 */

const PROVIDER = 'zoho_mcp' as const;
const aad = (id: string) => `integration:${PROVIDER}:${id}`;

export interface ZohoMcpSecrets {
  connectionId: string;
  url: string;
  key: string | null;
}

export interface ZohoMcpStatus {
  connected: boolean;
  /** The server's origin only, never the path (it can hold the key). */
  host: string | null;
  connectedAt: string | null;
  lastUsed: string | null;
  lastError: string | null;
}

export class ZohoMcpInputError extends Error {
  readonly status = 400;
}

/** An https URL (http only for a local test server). */
export function parseMcpUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new ZohoMcpInputError('That is not a web address. Paste the server URL from the Zoho MCP page.');
  }
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) throw new ZohoMcpInputError('The Zoho MCP server URL must start with https://.');
  return url;
}

async function liveRow() {
  const [row] = await db
    .select()
    .from(integrationConnections)
    .where(and(eq(integrationConnections.provider, PROVIDER), eq(integrationConnections.scope, 'firm'), isNull(integrationConnections.revokedAt)))
    .orderBy(desc(integrationConnections.connectedAt))
    .limit(1);
  return row ?? null;
}

/** Stores the URL and key encrypted and retires the previous connection. */
export async function saveZohoMcpConnection(ctx: AuthContext, input: { url: string; key?: string | null }): Promise<{ id: string; host: string }> {
  assertIntegrationStaff(ctx);
  const url = parseMcpUrl(input.url);
  const key = input.key?.trim() || null;
  const id = randomUUID();
  const sealed = encryptSecrets({ url: url.toString(), ...(key ? { key } : {}) }, aad(id));
  if (!sealed) throw new ZohoMcpInputError('Paste the Zoho MCP server URL.');
  const now = new Date();
  await db.transaction(async (tx) => {
    await tx
      .update(integrationConnections)
      .set({ status: 'revoked', revokedAt: now, updatedAt: now })
      .where(and(eq(integrationConnections.provider, PROVIDER), eq(integrationConnections.scope, 'firm'), isNull(integrationConnections.revokedAt)));
    await tx.insert(integrationConnections).values({
      id,
      provider: PROVIDER,
      scope: 'firm',
      engagementId: null,
      accountsServer: url.origin,
      apiDomain: url.origin,
      location: 'mcp',
      refreshTokenEnc: sealed,
      accessTokenEnc: null,
      expiresAt: null,
      scopes: null,
      status: 'active',
      connectedBy: ctx.userId,
      connectedAt: now,
      updatedAt: now,
    });
  });
  await recordAuditEvent(ctx, {
    action: 'integration.zoho_mcp.connected',
    summary: `Connected Zoho MCP (${url.host})`,
    metadata: { connectionId: id, host: url.host },
  });
  return { id, host: url.host };
}

/** Retires the live connection. Nothing to revoke at Zoho: the key is revoked on the Zoho MCP page. */
export async function disconnectZohoMcp(ctx: AuthContext): Promise<{ disconnected: boolean }> {
  assertIntegrationStaff(ctx);
  const row = await liveRow();
  if (!row) return { disconnected: false };
  const now = new Date();
  await db.update(integrationConnections).set({ status: 'revoked', revokedAt: now, updatedAt: now }).where(eq(integrationConnections.id, row.id));
  await recordAuditEvent(ctx, { action: 'integration.zoho_mcp.disconnected', summary: 'Disconnected Zoho MCP', metadata: { connectionId: row.id } });
  return { disconnected: true };
}

/** For the Connections row: no secret, only the origin, dates and the last error. */
export async function getZohoMcpStatus(ctx: AuthContext): Promise<ZohoMcpStatus> {
  assertIntegrationStaff(ctx);
  const row = await liveRow();
  if (!row) return { connected: false, host: null, connectedAt: null, lastUsed: null, lastError: null };
  return {
    connected: row.status !== 'revoked',
    host: row.accountsServer ? new URL(row.accountsServer).host : null,
    connectedAt: row.connectedAt.toISOString(),
    lastUsed: row.lastUsedAt?.toISOString() ?? null,
    lastError: row.lastError ?? null,
  };
}

/** The plain URL and key, for the server-side MCP client only. Staff only; null when not connected. */
export async function readZohoMcpSecrets(ctx: AuthContext): Promise<ZohoMcpSecrets | null> {
  assertIntegrationStaff(ctx);
  const row = await liveRow();
  if (!row) return null;
  const values = decryptSecrets(row.refreshTokenEnc, aad(row.id));
  if (!values.url) return null;
  return { connectionId: row.id, url: values.url, key: values.key ?? null };
}

/** Notes a call: clears the error on success, keeps a short reason on failure. */
export async function recordZohoMcpUse(ctx: AuthContext, connectionId: string, error: string | null): Promise<void> {
  assertIntegrationStaff(ctx);
  const now = new Date();
  await db
    .update(integrationConnections)
    .set(error ? { lastError: error.slice(0, 300), status: 'error', updatedAt: now } : { lastUsedAt: now, lastError: null, status: 'active', updatedAt: now })
    .where(and(eq(integrationConnections.id, connectionId), eq(integrationConnections.provider, PROVIDER)));
}
