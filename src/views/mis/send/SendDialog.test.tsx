import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const toastError = vi.fn();
const toastSuccess = vi.fn();
vi.mock('@/lib/toast-errors', () => ({ toastError: (...a: unknown[]) => toastError(...a), toastSuccess: (...a: unknown[]) => toastSuccess(...a) }));
const { SendDialog } = await import('./SendDialog');
const { SentTab } = await import('../sent/SentTab');

const VERSION = { id: 'v1', seq: 2, snapshot: { orgName: 'Acme', month: '2026-04', statement: { ebitda: 6250000 } } };
const SENDS = {
  sends: [{ id: 's1', versionId: 'v1', toList: [{ email: 'founder@acme.example', name: 'Founder' }], ccList: [{ email: 'cfo@acme.example' }], bccList: [], subject: 'Acme | MIS March 2026', status: 'sent', error: null, sentAt: '2026-04-05T10:00:00Z' }],
  last: { to: [{ email: 'founder@acme.example', name: 'Founder' }], cc: [{ email: 'cfo@acme.example' }], bcc: [] },
};
const calls: Array<{ url: string; method: string; body: unknown }> = [];

function stub(post: { status: number; body: unknown }) {
  calls.length = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (init?.method === 'POST') return new Response(JSON.stringify(post.body), { status: post.status });
      if (url.includes('/send?send=')) return new Response(JSON.stringify({ id: 's2', status: 'sent', error: null }));
      if (url.includes('/sends')) return new Response(JSON.stringify(SENDS));
      if (url.includes('/versions/')) return new Response(JSON.stringify({ version: VERSION }));
      if (url.includes('/versions?')) return new Response(JSON.stringify({ versions: [VERSION] }));
      return new Response('{}');
    }),
  );
}
const wrap = (node: React.ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{node}</QueryClientProvider>);

afterEach(() => {
  vi.unstubAllGlobals();
  toastError.mockClear();
  toastSuccess.mockClear();
});

describe('SendDialog', () => {
  it('fills the subject, takes last time’s people, and sends the chosen parts with the pack', async () => {
    stub({ status: 202, body: { ok: true, sendId: 's2', from: 'me@sbc.example' } });
    wrap(<SendDialog bookId="b1" month="2026-04" versionId="v1" seq={2} open onOpenChange={() => {}} />);
    await waitFor(() => expect((screen.getByLabelText('Subject') as HTMLInputElement).value).toBe('Acme | MIS April 2026 | EBITDA ₹62,50,000'));
    expect(screen.getByRole('button', { name: 'Send' })).toHaveProperty('disabled', true);
    fireEvent.click(await screen.findByRole('button', { name: 'Same as last time' }));
    fireEvent.click(screen.getByLabelText('Top customers'));
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('Sent to 2 people'));
    expect(calls.find((c) => c.method === 'POST')).toMatchObject({
      url: '/api/mis/books/b1/send',
      body: { versionId: 'v1', to: [{ email: 'founder@acme.example', name: 'Founder' }], cc: [{ email: 'cfo@acme.example', name: '' }], parts: { kpis: true, lines: true, customers: false, notes: true, salary: false }, attachPack: true },
    });
  });

  it('offers to connect Outlook when it is not linked', async () => {
    stub({ status: 409, body: { error: 'outlook_not_connected' } });
    wrap(<SendDialog bookId="b1" month="2026-04" versionId="v1" seq={2} open onOpenChange={() => {}} preset={SENDS.last} />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Send' })).toHaveProperty('disabled', false));
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByRole('link', { name: 'Connect Outlook' })).toBeTruthy();
    expect(toastError).toHaveBeenCalledWith('Could not send', 'Connect your Outlook first.');
  });
});

describe('SentTab', () => {
  it('lists each email with its people and status, and Send again opens the dialog with them', async () => {
    stub({ status: 202, body: {} });
    wrap(<SentTab bookId="b1" month="2026-04" />);
    expect(await screen.findByText('Acme | MIS March 2026')).toBeTruthy();
    expect(screen.getByText(/To Founder · Cc cfo@acme.example/)).toBeTruthy();
    expect(screen.getByText('Sent')).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Send again' }));
    expect(await screen.findByText('Send MIS email')).toBeTruthy();
    expect(screen.getAllByTitle('founder@acme.example').length).toBeGreaterThan(0);
  });
});
