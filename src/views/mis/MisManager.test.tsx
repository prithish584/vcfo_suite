import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

/** The MIS page shell: client picker, month, status, tabs and the empty state. `fetch` is stubbed. */

const replace = vi.fn();
let search = new URLSearchParams('');
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace }), usePathname: () => '/app/manager/mis', useSearchParams: () => search }));

const { MisManager } = await import('./MisManager');

function draft(publishedVersionId: string | null) {
  return {
    monthId: 'm1',
    manages: true,
    publishable: false,
    publishedVersionId,
    splits: [],
    unmatched: [],
    newColumns: [],
    uploads: { tb: null, timesheet: null },
    snapshot: { checks: [{ code: 'tb_read', label: 'Trial balance uploaded', status: 'fail', detail: 'Upload the Tally trial balance first.' }] },
  };
}

/** The header's Upload data menu and the Dashboard's cards read the month's files and the set-up; more specific keys come first. */
const STRIP = { '/api/mis/books/b1/uploads': { uploads: [] }, '/api/mis/books/b1/setup': { serviceLines: [], reportHeads: [{ id: 'h1' }], ledgerMap: {}, columns: [] } };

function stub(routes: Record<string, unknown>) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const key = Object.keys(routes).find((k) => url.startsWith(k));
      return new Response(JSON.stringify(key ? routes[key] : {}), { status: 200 });
    }),
  );
}

function renderPage(shellBase = '/app/manager') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MisManager shellBase={shellBase} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  replace.mockClear();
  search = new URLSearchParams('');
});
afterEach(() => vi.unstubAllGlobals());

describe('MisManager', () => {
  it('offers to start an MIS when there is none (manager)', async () => {
    stub({ '/api/mis/books': { books: [] } });
    renderPage();
    expect(await screen.findByText(/No MIS yet/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Start an MIS' })).toBeTruthy();
  });

  it('a project lead with no book is told to ask the manager, with no start button', async () => {
    stub({ '/api/mis/books': { books: [] } });
    renderPage('/app/lead');
    expect(await screen.findByText(/No MIS is assigned to you/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Start an MIS' })).toBeNull();
  });

  it('a project lead on the MIS team may start one, and an admin sees the MIS team button', async () => {
    stub({ '/api/mis/books': { books: [], canStart: true, managesTeam: true } });
    renderPage('/app/lead');
    expect(await screen.findByRole('button', { name: 'Start an MIS' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'MIS team' })).toBeTruthy();
  });

  it('opens the first book on the month in the address and shows its checks and status', async () => {
    search = new URLSearchParams('month=2026-04');
    stub({ ...STRIP, '/api/mis/books/b1': draft(null), '/api/mis/books': { books: [{ id: 'b1', orgName: 'Acme Services' }] } });
    renderPage();
    expect(await screen.findByText('Acme Services')).toBeTruthy();
    expect(screen.getAllByText('Apr-26').length).toBeGreaterThan(0);
    await waitFor(() => expect(screen.getByText('Trial balance uploaded')).toBeTruthy());
    expect(screen.getByText('Draft')).toBeTruthy();
    expect(screen.getByRole('tab', { name: /Dashboard/ })).toBeTruthy();
  });

  it('has no Uploads tab; an old ?tab=uploads link opens the Dashboard, and Upload data sits in the header', async () => {
    search = new URLSearchParams('month=2026-04&tab=uploads');
    stub({ ...STRIP, '/api/mis/books/b1': draft(null), '/api/mis/books': { books: [{ id: 'b1', orgName: 'Acme Services' }] } });
    renderPage();
    expect(await screen.findByRole('button', { name: /Upload data/ })).toBeTruthy();
    expect(screen.getByRole('tab', { name: /Dashboard/ }).getAttribute('aria-selected')).toBe('true');
    expect(screen.queryByRole('tab', { name: /Uploads/ })).toBeNull();
    expect(screen.queryByText(/Data for/)).toBeNull();
  });

  it('a published month says so', async () => {
    search = new URLSearchParams('month=2026-04');
    stub({
      '/api/mis/books/b1/versions': { versions: [{ id: 'v1', monthId: 'm1', seq: 1, note: '', publishedAt: '2026-05-05T10:00:00Z', publishedByName: 'X' }] },
      ...STRIP, '/api/mis/books/b1': draft('v1'),
      '/api/mis/books': { books: [{ id: 'b1', orgName: 'Acme' }] },
    });
    renderPage();
    expect(await screen.findByText('Published v1')).toBeTruthy();
  });
});
