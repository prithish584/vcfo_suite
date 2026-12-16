import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('@/components/ui/toast-saved', () => ({ toastSaved: vi.fn() }));
vi.mock('react-hot-toast', () => ({ default: { error: vi.fn() } }));

const { FilingProofEditorDialog } = await import('./FilingProofEditor');

/** A fetch stub: the proofs list, the filing's details, and 200 for every write. */
function stubFetch(details: Record<string, unknown>) {
  const calls: Array<{ url: string; method: string; body?: string }> = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, method: init?.method ?? 'GET', body: init?.body as string | undefined });
      if (url.endsWith('/proofs')) return new Response(JSON.stringify({ proofs: [] }));
      if (url.startsWith('/api/client/compliances?id=')) return new Response(JSON.stringify({ filing: details }));
      return new Response('{}');
    }),
  );
  return calls;
}

function open(onClose = vi.fn()) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <FilingProofEditorDialog instanceId="f1" label="TDS return 26Q" onClose={onClose} />
    </QueryClientProvider>,
  );
  return onClose;
}

afterEach(() => vi.unstubAllGlobals());

describe('filing proof editor', () => {
  it('saves the typed details and marks the filing filed in one press of the footer button', async () => {
    const calls = stubFetch({ filedOn: null });
    const onClose = open();
    const main = await screen.findByRole('button', { name: 'Save and mark filed' });
    fireEvent.change(screen.getByLabelText(/ARN \/ acknowledgement no\./), { target: { value: 'ACK123' } });
    fireEvent.click(main);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const writes = calls.filter((c) => c.method === 'PATCH').map((c) => c.url);
    // Details first, then the filing itself, so nothing typed is lost.
    expect(writes).toEqual(['/api/client/compliances/f1/details', '/api/filings/f1/status']);
    expect(calls.find((c) => c.url === '/api/client/compliances/f1/details')?.body).toContain('ACK123');
  });

  it('keeps the main button in the pinned footer, not lower down the form', async () => {
    stubFetch({ filedOn: null });
    open();
    const main = await screen.findByRole('button', { name: 'Save and mark filed' });
    expect(main.parentElement?.className).toContain('sticky');
  });

  it('only offers Save details once the filing is filed', async () => {
    stubFetch({ filedOn: '2026-12-10' });
    open();
    await screen.findByText(/Filed on/);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Save details' })).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'Save and mark filed' })).toBeNull();
  });
});
