import 'server-only';

import type { AuthContext } from '@/auth/guards';
import { status as mcpStatus } from '@/lib/ask/tools/mcp/client';
import { status as webStatus } from '@/lib/ask/tools/web-search';

/**
 * Status of the two connectors built on `loop/ask-m4b`, for the Connections rows built on
 * `loop/ask-m4a`: Web search (`src/lib/ask/tools/web-search.ts`, the key, its last use and last
 * error) and Zoho MCP (`src/lib/ask/tools/mcp/client.ts`, the connection the integrations
 * repository stores). Both answer in this same shape.
 */

export interface OptionalConnectorStatus {
  connected: boolean;
  lastUsed: string | null;
  lastError: string | null;
}

/** Web search (Tavily, Brave as fallback): connected when WEB_SEARCH_API_KEY is set. */
export async function webSearchStatus(env: Record<string, string | undefined> = process.env): Promise<OptionalConnectorStatus> {
  return webStatus(env);
}

/** Zoho MCP: connected once a staff member saved its URL (and key) on the Connections row. */
export async function zohoMcpStatus(ctx: AuthContext): Promise<OptionalConnectorStatus> {
  return mcpStatus(ctx);
}
