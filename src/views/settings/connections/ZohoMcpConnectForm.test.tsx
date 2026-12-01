import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ZohoMcpConnectForm } from './ZohoMcpConnectForm';

/**
 * The Zoho MCP connect form (ask-general 4.6): not connected shows the URL and key fields and
 * posts them once; connected shows the host, Reconnect and Disconnect, and never a saved key.
 */

const off = { connected: false, host: null, connectedAt: null, lastUsed: null, lastError: null };
const on = { connected: true, host: 'books.zohomcp.in', connectedAt: '2026-12-01T09:00:00.000Z', lastUsed: null, lastError: null };

afterEach(() => vi.unstubAllGlobals());

describe('ZohoMcpConnectForm', () => {
  it('posts the pasted URL and key, then shows the connected host', async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) =>
      init?.method === 'POST' ? new Response(JSON.stringify({ ok: true, host: 'books.zohomcp.in' })) : new Response(JSON.stringify(on)),
    );
    vi.stubGlobal('fetch', fetchMock);
    render(<ZohoMcpConnectForm initial={off} />);
    expect(screen.getByText('Not connected')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Server URL'), { target: { value: 'https://books.zohomcp.in/mcp/abc' } });
    fireEvent.change(screen.getByLabelText(/^Key/), { target: { value: 'zk-1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
    await waitFor(() => expect(screen.getByText('books.zohomcp.in')).toBeTruthy());
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')!;
    expect(post[0]).toBe('/api/integrations/zoho-mcp');
    expect(JSON.parse(String(post[1]!.body))).toEqual({ url: 'https://books.zohomcp.in/mcp/abc', key: 'zk-1' });
    expect(screen.getByRole('button', { name: 'Disconnect' })).toBeTruthy();
    expect(screen.queryByLabelText('Server URL')).toBeNull();
  });

  it('shows the error the server gives', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: 'The Zoho MCP server URL must start with https://.' }), { status: 400 })));
    render(<ZohoMcpConnectForm initial={off} />);
    fireEvent.change(screen.getByLabelText('Server URL'), { target: { value: 'https://x.test/mcp' } });
    fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
    await waitFor(() => expect(screen.getByText('The Zoho MCP server URL must start with https://.')).toBeTruthy());
  });

  it('disconnects from the connected state', async () => {
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => new Response(JSON.stringify(init?.method === 'DELETE' ? { ok: true } : off)));
    vi.stubGlobal('fetch', fetchMock);
    render(<ZohoMcpConnectForm initial={on} />);
    expect(screen.getByText('Connected')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }));
    await waitFor(() => expect(screen.getByText('Not connected')).toBeTruthy());
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(true);
  });
});
