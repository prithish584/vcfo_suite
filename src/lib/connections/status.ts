import 'server-only';

import type { AuthContext } from '@/auth/guards';
import { CONNECTOR_LABEL, CONNECTOR_PURPOSE, type ConnectionStatusDto, type ConnectorId, type ConnectorState } from '@/data/connections';
import { getFirmConnection } from '@/db/repositories/integrations';
import { getOutlookStatus } from '@/db/repositories/outlook-connections';
import { tallyConnectorSummary } from '@/db/repositories/receivables';
import { gstzenGate } from '@/lib/gstzen/gate';
import { gstzenConfigured } from '@/lib/card-agents/config';
import { isFirmWideAdmin } from '@/lib/auth';
import { zohoConfigured } from '@/lib/integrations/zoho/oauth';
import { outlookConfigured } from '@/lib/outlook/oauth';
import { isWhatsAppConfigured, readWhatsAppConfig } from '@/lib/notify/channels';
import { resolveEmailProvider, resolveFromEmail } from '@/lib/email/send-email-shared';
import { webSearchStatus, zohoMcpStatus, type OptionalConnectorStatus } from './optional';

/**
 * GET /api/connections (docs/specs/ask-general/SPEC.md, Changes 7; fix_plan 4.2): one row per
 * connector with its state, last use and last error, read through the repositories and the
 * deployment's settings. No token, key or password is ever part of a row: only states, dates,
 * a mailbox address or a PC name, and the existing connect and disconnect routes.
 *
 * Each connector is read on its own; one that throws shows as an error row and never hides the rest.
 */

const NOT_SET_UP = 'Not set up for this deployment yet.';

type Row = Omit<ConnectionStatusDto, 'id' | 'label' | 'purpose' | 'scope'>;

const row = (state: ConnectorState, extra: Partial<Row> = {}): Row => ({
  state,
  detail: null,
  lastUsedAt: null,
  lastError: null,
  connectHref: null,
  disconnect: null,
  ...extra,
});

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

async function microsoft365(ctx: AuthContext): Promise<Row> {
  if (!outlookConfigured()) return row('not_set_up', { detail: NOT_SET_UP });
  const s = await getOutlookStatus(ctx);
  const connectHref = '/api/outlook/connect';
  if (!s.connected) return row('not_connected', { connectHref });
  return row('connected', { detail: s.msEmail ?? null, connectHref, disconnect: { href: '/api/outlook/disconnect', method: 'DELETE' } });
}

async function zoho(ctx: AuthContext): Promise<Row> {
  if (!zohoConfigured()) return row('not_set_up', { detail: NOT_SET_UP });
  const connectHref = '/api/integrations/zoho/connect?return=connections';
  const conn = await getFirmConnection(ctx);
  if (!conn) return row('not_connected', { connectHref });
  return row(conn.status === 'active' && !conn.lastError ? 'connected' : 'error', {
    detail: conn.location ? `Zoho data centre: ${conn.location.toUpperCase()}` : null,
    lastUsedAt: iso(conn.lastUsedAt),
    lastError: conn.lastError ?? null,
    connectHref,
    disconnect: { href: '/api/integrations/zoho/disconnect', method: 'POST' },
  });
}

function fromOptional(s: OptionalConnectorStatus): Row {
  return row(s.connected ? (s.lastError ? 'error' : 'connected') : 'not_connected', { lastUsedAt: s.lastUsed, lastError: s.lastError });
}

async function gstzen(ctx: AuthContext): Promise<Row> {
  const gate = await gstzenGate(ctx.userId);
  const connectHref = isFirmWideAdmin(ctx.role) ? (ctx.role === 'super_admin' ? '/app/super/agent-settings' : '/app/admin/agent-settings') : null;
  if (gate.open === true) return row('connected', { connectHref });
  // The deployment lacks the GSTZen login: nothing a person can connect yet.
  if (!gstzenConfigured()) return row('not_set_up', { detail: NOT_SET_UP });
  return row('not_connected', { detail: gate.message, connectHref });
}

async function tally(ctx: AuthContext): Promise<Row> {
  const s = await tallyConnectorSummary(ctx);
  const connectHref = '/receivables/manager';
  if (s.paired === 0) return row('not_connected', { detail: 'Pair the Tally connector from a receivables sheet.', connectHref });
  const pcs = s.paired === 1 ? '1 paired PC' : `${s.paired} paired PCs`;
  return row(s.online > 0 ? 'connected' : 'error', {
    detail: `${pcs}, ${s.online} online`,
    lastUsedAt: s.lastSeenAt,
    lastError: s.online > 0 ? null : 'No paired PC has checked in recently. Start the connector on the Tally PC.',
    connectHref,
  });
}

function whatsapp(): Row {
  return isWhatsAppConfigured(readWhatsAppConfig()) ? row('connected') : row('not_set_up', { detail: NOT_SET_UP });
}

function email(): Row {
  const provider = resolveEmailProvider();
  const ready = Boolean(resolveFromEmail()) && (provider === 'ses' || Boolean(process.env.RESEND_API_KEY?.trim()));
  return ready ? row('connected', { detail: provider === 'ses' ? 'Amazon SES' : 'Resend' }) : row('not_set_up', { detail: NOT_SET_UP });
}

const READERS: Record<ConnectorId, (ctx: AuthContext) => Promise<Row> | Row> = {
  microsoft365,
  zoho,
  zoho_mcp: async (ctx) => fromOptional(await zohoMcpStatus(ctx)),
  gstzen,
  tally,
  whatsapp,
  email,
  web_search: async () => fromOptional(await webSearchStatus()),
};

/** Every connector, in the Connections page's order. The caller is staff (the route checks). */
export async function listConnections(ctx: AuthContext): Promise<ConnectionStatusDto[]> {
  const ids = Object.keys(READERS) as ConnectorId[];
  return Promise.all(
    ids.map(async (id) => {
      let r: Row;
      try {
        r = await READERS[id](ctx);
      } catch (error) {
        console.warn('[connections] status failed', id, error instanceof Error ? error.message : error);
        r = row('error', { lastError: 'The status could not be read just now.' });
      }
      return { id, label: CONNECTOR_LABEL[id], purpose: CONNECTOR_PURPOSE[id], scope: id === 'microsoft365' ? 'you' : 'firm', ...r } satisfies ConnectionStatusDto;
    }),
  );
}
