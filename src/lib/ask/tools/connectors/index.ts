import 'server-only';

import { mailReadRequested } from '@/lib/outlook/oauth';
import type { StaffAreaContext } from '../staff-areas';
import type { AskTool } from '../types';
import { CALCULATE_TOOLS } from '../calculate';
import { QUERY_RECORDS_TOOLS } from '../query-records';
import { AGENT_TOOLS } from './agents';
import { BOARD_TOOLS } from './board';
import { FIND_CLIENT_TOOLS } from './find-client';
import { GSTZEN_TOOLS } from './gstzen';
import { OUTLOOK_TOOLS } from './outlook';
import { RECEIVABLES_TOOLS } from './receivables';
import { SHAREPOINT_TOOLS } from './sharepoint';
import { TALLY_TOOLS } from './tally';
import { ZOHO_TOOLS } from './zoho';
import { WEB_SEARCH_TOOLS } from '../web-search';

/**
 * The connector read tools (Phase 3) as one list, so the answer path (`pipeline.ts`) and the agent
 * loop (`agent/tools.ts`) offer the same tools in the same order. The order is fixed, which keeps
 * the model's tool list byte for byte the same between calls, so the prompt cache holds.
 *
 * Staff only: every tool reads through the caller's scoped repositories, and neither caller hands
 * them to the client shell. Notes: `docs/context/notes/ask-connectors.md`.
 */
export const CONNECTOR_TOOLS: Readonly<Record<string, AskTool<StaffAreaContext>>> = {
  ...RECEIVABLES_TOOLS,
  ...BOARD_TOOLS,
  ...ZOHO_TOOLS,
  ...TALLY_TOOLS,
  ...SHAREPOINT_TOOLS,
  ...FIND_CLIENT_TOOLS,
  ...GSTZEN_TOOLS,
  ...OUTLOOK_TOOLS,
  // ask-general (M3): general reads that are not connectors but sit in the same shared list.
  ...CALCULATE_TOOLS,
  ...QUERY_RECORDS_TOOLS,
  // Phase 4: the agent runs and the one approval inbox. Last, so the Phase 3 order stays as it was.
  ...AGENT_TOOLS,
  // ask-general 4.5: the web search read (Tavily, Brave fallback). After the Phase 4 reads, so their order stays.
  ...WEB_SEARCH_TOOLS,
};

/**
 * Tools the agent loop leaves out. `checkGstin` calls the GSTZen validator outside the firm and
 * writes an audit event each time, so it stays on the answer path, where one question makes at
 * most a few calls, and is not handed to a loop that may run for many turns.
 */
export const NOT_FOR_AGENT_LOOP: ReadonlySet<string> = new Set(['checkGstin']);

export interface ConnectorToolOptions {
  /** True when the Outlook mail and calendar reads may be offered. Defaults to OUTLOOK_MAIL_READ_ENABLED. */
  mailRead?: boolean;
  /** True for the agent loop, which leaves out `NOT_FOR_AGENT_LOOP`. */
  forAgent?: boolean;
}

/** True when this tool is offered under these options. */
function offered(name: string, options: ConnectorToolOptions): boolean {
  if (name in OUTLOOK_TOOLS && !(options.mailRead ?? mailReadRequested())) return false;
  if (options.forAgent && NOT_FOR_AGENT_LOOP.has(name)) return false;
  return true;
}

/** The connector tools to offer, in their fixed order. */
export function connectorTools(options: ConnectorToolOptions = {}): AskTool<StaffAreaContext>[] {
  return Object.entries(CONNECTOR_TOOLS)
    .filter(([name]) => offered(name, options))
    .map(([, tool]) => tool);
}

/** One connector tool by name, or undefined when there is none or it is not offered. */
export function connectorTool(name: string, options: ConnectorToolOptions = {}): AskTool<StaffAreaContext> | undefined {
  const tool = Object.hasOwn(CONNECTOR_TOOLS, name) ? CONNECTOR_TOOLS[name] : undefined;
  return tool && offered(name, options) ? tool : undefined;
}
