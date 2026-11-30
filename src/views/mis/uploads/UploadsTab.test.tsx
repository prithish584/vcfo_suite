import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

/** The Uploads tab: drop zones, the staged result with Apply, and the set-up-once cards. `fetch` is stubbed. */

vi.mock('@/lib/toast-errors', () => ({ toastError: vi.fn(), toastSuccess: vi.fn() }));
const { UploadsTab } = await import('./UploadsTab');

const LINE = { id: 'l1', code: 'TA', name: 'TA', kind: 'line', sort: 0 };
const HEAD = { id: 'h1', name: 'Legal & Professional', type: 'overhead', serviceLineId: null, sort: 0 };
const calls: Array<{ url: string; method: string; body: unknown }> = [];

function stub(draftOver: object = {}) {
  calls.length = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, method: init?.method ?? 'GET', body: init?.body });
      const ok = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
      if (url.includes('/setup')) return ok({ serviceLines: [LINE], reportHeads: [HEAD], ledgerMap: {}, columns: [] });
      if (url.includes('/uploads?')) return ok({ uploads: [] });
      if (url.endsWith('/uploads') && init?.method === 'POST')
        return ok(
          {
            upload: { id: 'up1', kind: 'tb', fileName: 'tb.xlsx', sheetName: 'TB', status: 'staged', stats: { rows: 188, periodText: '1-Apr-26 to 30-Apr-26', debit: 10, credit: 10 }, createdAt: '', appliedAt: null },
            month: '2026-04',
            unmappedLedgers: ['Stray'],
          },
          201,
        );
      if (url.includes('/apply')) return ok({ upload: { id: 'up1', status: 'applied' } });
      if (url.includes('/ledger-map')) return ok({ saved: 1 });
      return ok({
        monthId: 'm1',
        manages: true,
        publishable: false,
        publishedVersionId: null,
        splits: [],
        unmatched: [],
        newColumns: [],
        uploads: { tb: null, timesheet: null },
        snapshot: { checks: [], statement: { unmapped: [] } },
        ...draftOver,
      });
    }),
  );
}

function renderTab() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <UploadsTab bookId="b1" month="2026-04" onOpenMonth={() => undefined} />
    </QueryClientProvider>,
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('UploadsTab', () => {
  it('uploads a trial balance as a tb file, shows what it found, and applies it', async () => {
    stub();
    renderTab();
    const input = await screen.findByLabelText('Choose Tally trial balance');
    fireEvent.change(input, { target: { files: [new File(['x'], 'tb.xlsx')] } });
    expect(await screen.findByText('188 ledgers · 1-Apr-26 to 30-Apr-26')).toBeTruthy();
    expect(screen.getByText('Debit equals credit')).toBeTruthy();
    const post = calls.find((c) => c.method === 'POST' && c.url.endsWith('/uploads'))!;
    expect((post.body as FormData).get('kind')).toBe('tb');
    fireEvent.click(screen.getByRole('button', { name: 'Apply to Apr-26' }));
    await waitFor(() => expect(calls.some((c) => c.url === '/api/mis/uploads/up1/apply')).toBe(true));
  });

  it('a timesheet upload asks for the page month', async () => {
    stub();
    renderTab();
    fireEvent.change(await screen.findByLabelText('Choose entomo report'), { target: { files: [new File(['x'], 'ts.xlsx')] } });
    await waitFor(() => expect(calls.some((c) => c.method === 'POST')).toBe(true));
    const fd = calls.find((c) => c.method === 'POST')!.body as FormData;
    expect([fd.get('kind'), fd.get('month')]).toEqual(['timesheet', '2026-04']);
  });

  it('shows a card for each kind of new thing in the applied files', async () => {
    stub({
      snapshot: { checks: [], statement: { unmapped: [{ ledger: 'Stray Ledger', monthAmount: 5, closingSigned: 0 }] } },
      unmatched: [{ sourceRow: 3, rawCode: null, rawName: 'New Person', gross: 50000, timesheetHours: 152, hours: {} }],
      newColumns: ['Client Z'],
    });
    renderTab();
    expect(await screen.findByText('New ledgers to map')).toBeTruthy();
    expect(screen.getByText('Stray Ledger')).toBeTruthy();
    expect(screen.getByText('New employee found')).toBeTruthy();
    expect(screen.getByText('New Person')).toBeTruthy();
    expect(screen.getByText('New client columns')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Report head for Stray Ledger'), { target: { value: 'h1' } });
    fireEvent.click(screen.getByRole('button', { name: /Save 1 mappings/ }));
    await waitFor(() => expect(calls.find((c) => c.url.includes('/ledger-map'))?.body).toBe(JSON.stringify({ entries: [{ ledger: 'Stray Ledger', headId: 'h1' }] })));
  });
});
