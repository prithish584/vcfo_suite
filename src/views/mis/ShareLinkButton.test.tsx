import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ShareLinkButton } from './ShareLinkButton';

/** The Share link button: off until the month is exported; make, copy, renew and stop the link. */

const LINK = { id: 'l1', token: 'tok'.repeat(10), expiresAt: '2026-07-31T10:00:00Z', viewCount: 3, lastViewedAt: '2026-05-03T09:00:00Z', createdAt: '2026-05-02T10:00:00Z' };
const calls: Array<{ url: string; method: string }> = [];

function stub(published: boolean, link: typeof LINK | null) {
  calls.length = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      calls.push({ url, method });
      if (url.endsWith('/share')) {
        if (method === 'POST') return new Response(JSON.stringify({ link: LINK }), { status: 201 });
        if (method === 'DELETE') return new Response(JSON.stringify({ ok: true }));
        return new Response(JSON.stringify({ link }));
      }
      return new Response(JSON.stringify({ publishedVersionId: published ? 'v1' : null, uploads: {}, snapshot: { checks: [] } }));
    }),
  );
}

const view = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ShareLinkButton bookId="b1" month="2026-04" />
    </QueryClientProvider>,
  );

afterEach(() => vi.unstubAllGlobals());

describe('ShareLinkButton', () => {
  it('is off until the month is exported', async () => {
    stub(false, null);
    view();
    await waitFor(() => expect(calls.length).toBeGreaterThan(0));
    expect((screen.getByRole('button', { name: /Share link/ }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('makes a link when there is none', async () => {
    stub(true, null);
    view();
    await waitFor(() => expect((screen.getByRole('button', { name: /Share link/ }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: /Share link/ }));
    fireEvent.click(await screen.findByRole('button', { name: 'Make share link' }));
    await waitFor(() => expect(calls).toContainEqual({ url: '/api/mis/books/b1/months/2026-04/share', method: 'POST' }));
  });

  it('shows the live link with how often it was opened, and can stop it', async () => {
    stub(true, LINK);
    view();
    await waitFor(() => expect((screen.getByRole('button', { name: /Share link/ }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: /Share link/ }));
    expect(((await screen.findByLabelText('Share link')) as HTMLInputElement).value).toMatch(/\/mis\/s\/(tok){10}$/);
    expect(screen.getByText(/Opened 3 times/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Stop link' }));
    await waitFor(() => expect(calls).toContainEqual({ url: '/api/mis/books/b1/months/2026-04/share', method: 'DELETE' }));
  });
});
