import type { AuthContext } from '@/auth/guards';

/**
 * Status of the two connectors the parallel branch `loop/ask-m4b` builds: Web search
 * (`src/lib/ask/tools/web-search.ts`) and Zoho MCP (`src/lib/ask/tools/mcp/client.ts`). Both export
 * a `status()` with this same shape. Until that branch merges, these stand-ins answer from the
 * deployment's settings only and report not connected when they are absent, so the Connections
 * rows already show. At merge, each body becomes a call to that branch's `status()`.
 */

export interface OptionalConnectorStatus {
  connected: boolean;
  lastUsed: string | null;
  lastError: string | null;
}

const OFF: OptionalConnectorStatus = { connected: false, lastUsed: null, lastError: null };

/** Web search (Tavily, Brave as fallback): connected when WEB_SEARCH_API_KEY is set. */
export async function webSearchStatus(env: Record<string, string | undefined> = process.env): Promise<OptionalConnectorStatus> {
  return env.WEB_SEARCH_API_KEY?.trim() ? { connected: true, lastUsed: null, lastError: null } : OFF;
}

/** Zoho MCP: its keys are stored by item 4.6 on `loop/ask-m4b`, so here it is never connected yet. */
export async function zohoMcpStatus(ctx: AuthContext): Promise<OptionalConnectorStatus> {
  void ctx;
  return OFF;
}
