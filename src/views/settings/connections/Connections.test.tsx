import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ConnectionStatusDto } from '@/data/connections';
import { Connections } from './Connections';
import { connectLabel } from './connect-label';

/** Settings > Connections (fix_plan 4.3): rows and buttons from a mocked GET /api/connections. */

const base = { lastUsedAt: null, lastError: null, detail: null, connectHref: null, disconnect: null, purpose: 'What it gives' } as const;

const ROWS: ConnectionStatusDto[] = [
  { ...base, id: 'microsoft365', label: 'Microsoft 365', scope: 'you', state: 'connected', connectHref: '/api/outlook/connect' },
  {
    ...base,
    id: 'zoho',
    label: 'Zoho',
    scope: 'firm',
    state: 'error',
    lastError: 'The Zoho sign-in was refused.',
    lastUsedAt: '2026-12-01T09:00:00.000Z',
    connectHref: '/api/integrations/zoho/connect?return=connections',
    disconnect: { href: '/api/integrations/zoho/disconnect', method: 'POST' },
  },
  { ...base, id: 'zoho_mcp', label: 'Zoho MCP', scope: 'firm', state: 'not_connected' },
  { ...base, id: 'gstzen', label: 'GSTZen', scope: 'firm', state: 'not_set_up', detail: 'Not set up for this deployment yet.' },
  { ...base, id: 'tally', label: 'Tally', scope: 'firm', state: 'not_connected', connectHref: '/receivables/manager' },
  { ...base, id: 'whatsapp', label: 'WhatsApp', scope: 'firm', state: 'connected' },
  { ...base, id: 'email', label: 'Email', scope: 'firm', state: 'connected', detail: 'Resend' },
  { ...base, id: 'web_search', label: 'Web search', scope: 'firm', state: 'not_connected' },
];

function mockFetch() {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === '/api/connections') return new Response(JSON.stringify({ connections: ROWS }), { status: 200 });
    if (url === '/api/outlook') return new Response(JSON.stringify({ configured: true, connected: true, msEmail: 'lead@firm.in', sharepointConfigured: false }), { status: 200 });
    if (url === '/api/integrations/zoho/disconnect' && init?.method === 'POST') return new Response(JSON.stringify({ revokedAtZoho: true }), { status: 200 });
    return new Response('{}', { status: 404 });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function renderIt() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <Connections />
    </QueryClientProvider>,
  );
}

const rowOf = (id: string) => document.querySelector(`[data-connector="${id}"]`) as HTMLElement;

afterEach(() => vi.unstubAllGlobals());

describe('Connections', () => {
  it('shows the mailbox on its own card and one row per firm connector with its status', async () => {
    mockFetch();
    renderIt();
    await waitFor(() => expect(rowOf('zoho')).toBeTruthy());
    expect(screen.getByRole('heading', { name: 'Your mailbox' })).toBeTruthy();
    const list = screen.getByRole('list', { name: 'Firm connections' });
    expect(within(list).getAllByRole('listitem').map((li) => li.getAttribute('data-connector'))).toEqual([
      'zoho',
      'zoho_mcp',
      'gstzen',
      'tally',
      'whatsapp',
      'email',
      'web_search',
    ]);
    expect(within(rowOf('zoho')).getByText('Needs attention')).toBeTruthy();
    expect(within(rowOf('zoho')).getByText('The Zoho sign-in was refused.')).toBeTruthy();
    expect(within(rowOf('zoho')).getByText(/Last used 1 Dec, 14:30/)).toBeTruthy();
    expect(within(rowOf('gstzen')).getByText('Not set up')).toBeTruthy();
    expect(within(rowOf('email')).getByText('Connected')).toBeTruthy();
    expect(within(rowOf('web_search')).getByText('Not connected')).toBeTruthy();
  });

  it('puts each connector\'s logo on its row', async () => {
    mockFetch();
    renderIt();
    await waitFor(() => expect(rowOf('zoho')).toBeTruthy());
    expect(rowOf('zoho').querySelector('[data-logo="zoho"]')).toBeTruthy();
    expect(rowOf('zoho_mcp').querySelector('[data-logo="zoho"]')).toBeTruthy();
    expect(rowOf('gstzen').querySelector('[data-logo="gstzen"]')).toBeTruthy();
    expect(rowOf('tally').querySelector('[data-logo="tally"]')).toBeTruthy();
    expect(rowOf('whatsapp').querySelector('[data-logo="whatsapp"]')).toBeTruthy();
    expect(rowOf('email').querySelector('[data-logo="email"]')).toBeTruthy();
    expect(rowOf('web_search').querySelector('[data-logo="web"]')).toBeTruthy();
  });

  it('starts the existing flows: Reconnect for Zoho, Connect for Tally, none where there is nothing to connect', async () => {
    mockFetch();
    renderIt();
    await waitFor(() => expect(rowOf('zoho')).toBeTruthy());
    expect(within(rowOf('zoho')).getByRole('link', { name: 'Reconnect' }).getAttribute('href')).toBe('/api/integrations/zoho/connect?return=connections');
    expect(within(rowOf('tally')).getByRole('link', { name: 'Connect' }).getAttribute('href')).toBe('/receivables/manager');
    expect(within(rowOf('gstzen')).queryByRole('link')).toBeNull();
    expect(within(rowOf('whatsapp')).queryByRole('link')).toBeNull();
    expect(within(rowOf('tally')).queryByRole('button', { name: 'Disconnect' })).toBeNull();
  });

  it('asks before Disconnect and then calls the existing route', async () => {
    const fetchMock = mockFetch();
    renderIt();
    await waitFor(() => expect(rowOf('zoho')).toBeTruthy());
    fireEvent.click(within(rowOf('zoho')).getByRole('button', { name: 'Disconnect' }));
    const confirm = within(rowOf('zoho')).getByRole('alertdialog');
    expect(fetchMock).not.toHaveBeenCalledWith('/api/integrations/zoho/disconnect', expect.anything());
    fireEvent.click(within(confirm).getByRole('button', { name: 'Disconnect' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/integrations/zoho/disconnect', { method: 'POST' }));
  });
});

describe('connectLabel', () => {
  it('says Connect, Reconnect or Manage', () => {
    expect(connectLabel({ state: 'not_connected', connectHref: '/api/outlook/connect' })).toBe('Connect');
    expect(connectLabel({ state: 'error', connectHref: '/api/outlook/connect' })).toBe('Reconnect');
    expect(connectLabel({ state: 'connected', connectHref: '/app/admin/agent-settings' })).toBe('Manage');
    expect(connectLabel({ state: 'not_set_up', connectHref: '/api/outlook/connect' })).toBeNull();
    expect(connectLabel({ state: 'not_connected', connectHref: null })).toBeNull();
  });
});

describe('Connections: the Zoho MCP row', () => {
  it('puts the Zoho MCP connect form on its row (merge F.1)', async () => {
    mockFetch();
    renderIt();
    await waitFor(() => expect(rowOf('zoho_mcp')).toBeTruthy());
    const form = within(rowOf('zoho_mcp')).getByRole('form', { name: 'Connect Zoho MCP' });
    expect(within(form).getByLabelText('Server URL')).toBeTruthy();
    // The row's own chip is the only status shown for it.
    expect(within(rowOf('zoho_mcp')).getAllByText('Not connected')).toHaveLength(1);
    expect(within(rowOf('zoho')).queryByRole('form')).toBeNull();
  });
});

