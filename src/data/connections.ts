/**
 * The connectors listed in Settings > Connections (docs/specs/ask-general/SPEC.md, Changes 7).
 * Pure data, shared by `GET /api/connections`, the Connections section and the chat's Connect
 * button. "Your mailbox" (Microsoft 365) belongs to the signed-in person; the rest are firm-wide.
 */

export const CONNECTOR_IDS = ['microsoft365', 'zoho', 'zoho_mcp', 'gstzen', 'tally', 'whatsapp', 'email', 'web_search'] as const;
export type ConnectorId = (typeof CONNECTOR_IDS)[number];

export const CONNECTOR_LABEL: Record<ConnectorId, string> = {
  microsoft365: 'Microsoft 365',
  zoho: 'Zoho',
  zoho_mcp: 'Zoho MCP',
  gstzen: 'GSTZen',
  tally: 'Tally',
  whatsapp: 'WhatsApp',
  email: 'Email',
  web_search: 'Web search',
};

/** What each connector gives the app, in one short line under its name. */
export const CONNECTOR_PURPOSE: Record<ConnectorId, string> = {
  microsoft365: 'Your Outlook mail, calendar and the SharePoint client folders',
  zoho: 'Zoho Books, Invoice and Payroll for the firm and its clients',
  zoho_mcp: 'Zoho tools for Ask VCFO through the Zoho MCP server',
  gstzen: 'GST returns, notices and GSTIN checks',
  tally: 'Sales and receipts from TallyPrime on the office PC',
  whatsapp: 'WhatsApp nudges to staff and clients',
  email: 'Outgoing email from the app',
  web_search: 'Web search for Ask VCFO',
};

/**
 * - connected: working.
 * - error: connected once, but the last call failed or the sign-in needs renewing.
 * - not_connected: nobody has connected it yet; Connect starts the flow.
 * - not_set_up: the deployment lacks its settings, so there is nothing to connect yet.
 */
export type ConnectorState = 'connected' | 'error' | 'not_connected' | 'not_set_up';

export interface ConnectionStatusDto {
  id: ConnectorId;
  label: string;
  purpose: string;
  /** `you` for the person's own mailbox, `firm` for everything the firm shares. */
  scope: 'you' | 'firm';
  state: ConnectorState;
  /** One short line: the mailbox address, the paired PC, or why it is not set up. */
  detail: string | null;
  lastUsedAt: string | null;
  lastError: string | null;
  /** Where Connect or Reconnect goes: an existing connect route or the page that pairs it. Null when there is none. */
  connectHref: string | null;
  /** The existing route that disconnects it. Null when it cannot be disconnected here. */
  disconnect: { href: string; method: 'POST' | 'DELETE' } | null;
}

/** Tool results set `connect` to one of these when a connection would fix the refusal. */
export function isConnectorId(value: unknown): value is ConnectorId {
  return typeof value === 'string' && (CONNECTOR_IDS as readonly string[]).includes(value);
}
