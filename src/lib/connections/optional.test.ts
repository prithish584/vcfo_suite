import { describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';

/**
 * The Connections rows for Web search and Zoho MCP read the two connectors' own status (merge of
 * loop/ask-m4a and loop/ask-m4b, F.1): the web search key and its last use and error, and the Zoho
 * MCP connection stored by the integrations repository.
 */

vi.mock('server-only', () => ({}));
const mcpStatus = vi.fn();
vi.mock('@/lib/ask/tools/mcp/client', () => ({ status: (...a: unknown[]) => mcpStatus(...a) }));
const webStatus = vi.fn();
vi.mock('@/lib/ask/tools/web-search', () => ({ status: (...a: unknown[]) => webStatus(...a) }));

const { webSearchStatus, zohoMcpStatus } = await import('./optional');
const lead: AuthContext = { userId: 'u-lead', email: 'l@x.test', name: 'Lead', role: 'intern' };

describe('optional connector status', () => {
  it('web search: the connector status, with its last use and last error', async () => {
    webStatus.mockReturnValue({ connected: true, lastUsed: '2026-12-01T09:00:00.000Z', lastError: 'Tavily answered 429' });
    const env = { WEB_SEARCH_API_KEY: 'k' };
    await expect(webSearchStatus(env)).resolves.toEqual({ connected: true, lastUsed: '2026-12-01T09:00:00.000Z', lastError: 'Tavily answered 429' });
    expect(webStatus).toHaveBeenCalledWith(env);
  });

  it('Zoho MCP: the stored connection for this person', async () => {
    mcpStatus.mockResolvedValue({ connected: true, lastUsed: null, lastError: null });
    await expect(zohoMcpStatus(lead)).resolves.toEqual({ connected: true, lastUsed: null, lastError: null });
    expect(mcpStatus).toHaveBeenCalledWith(lead);
  });
});
