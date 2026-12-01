import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('@/lib/toast-errors', () => ({ toastError: vi.fn(), toastSuccess: vi.fn() }));
const { VersionsTab } = await import('./VersionsTab');

const snap = (revenue: number) => ({
  serviceLines: [],
  statement: { revenue, direct: 0, directOverheads: 0, corporateOverheads: 0, ebitda: revenue, pat: revenue, cashClosing: 0, lines: [] },
  salary: null,
  notes: [],
});
const VERSIONS = [
  { id: 'v2', monthId: 'm1', seq: 2, note: 'After the audit entry', publishedAt: '2026-05-06T10:00:00Z', publishedByName: 'Manager' },
  { id: 'v1', monthId: 'm1', seq: 1, note: '', publishedAt: '2026-05-05T10:00:00Z', publishedByName: 'Manager' },
];
const calls: Array<{ url: string; method: string; body: unknown }> = [];

function renderIt(node: React.ReactNode, draft: object = { manages: true, publishable: true }) {
  calls.length = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined });
      const ok = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
      if (url.includes('/publish')) return ok({ version: { id: 'v3', seq: 3 } }, 201);
      if (url.includes('/versions?')) return ok({ versions: VERSIONS });
      if (url === '/api/mis/versions/v1') return ok({ version: { ...VERSIONS[1], snapshot: snap(1000) } });
      if (url === '/api/mis/versions/v2') return ok({ version: { ...VERSIONS[0], snapshot: snap(1200) } });
      return ok(draft);
    }),
  );
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{node}</QueryClientProvider>);
}

afterEach(() => vi.unstubAllGlobals());

describe('VersionsTab', () => {
  it('lists versions newest first and compares one with the version before', async () => {
    renderIt(<VersionsTab bookId="b1" month="2026-04" />);
    expect(await screen.findByText('v2')).toBeTruthy();
    expect(screen.getByText('After the audit entry')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Compare with v1' }));
    expect(await screen.findByText('v2 against v1')).toBeTruthy();
    await waitFor(() => expect(screen.getAllByText('Revenue').length).toBeGreaterThan(0));
    expect(screen.getAllByText('₹200').length).toBeGreaterThan(0);
  });
});

// The PublishBar (Export menu) tests live in src/views/mis/PublishBar.test.tsx.
