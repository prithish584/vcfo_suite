import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('@/lib/toast-errors', () => ({ toastError: vi.fn(), toastSuccess: vi.fn() }));
const { OhAllocCard } = await import('./OhAllocCard');
const { ChecksPanel } = await import('./ChecksPanel');

const calls: Array<{ url: string; method: string; body: unknown }> = [];
const draft = {
  manages: true,
  uploads: { tb: { id: 't' }, timesheet: null },
  snapshot: {
    serviceLines: [
      { id: 'ta', code: 'TA', name: 'TA', kind: 'line', sort: 0 },
      { id: 'bss', code: 'BSS', name: 'BSS', kind: 'line', sort: 1 },
      { id: 'corp', code: 'Corporate', name: 'Corporate', kind: 'overhead_pool', sort: 2 },
    ],
    statement: { corporateOverheads: 100000, lines: [] },
    checks: [
      { code: 'net_profit', label: 'Profit vs Tally net profit', status: 'fail', detail: 'Difference 1,200' },
      { code: 'tb_tallies', label: 'Trial balance tallies (Debit = Credit)', status: 'ok' },
    ],
  },
};

function renderIt(node: React.ReactNode) {
  calls.length = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined });
      return new Response(JSON.stringify(init?.method ? { ok: true } : draft), { status: 200 });
    }),
  );
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{node}</QueryClientProvider>);
}

afterEach(() => vi.unstubAllGlobals());

describe('OhAllocCard', () => {
  it('lists revenue lines only, says when the total is not 100, and saves shares as fractions', async () => {
    renderIt(<OhAllocCard bookId="b1" month="2026-04" />);
    fireEvent.change(await screen.findByLabelText('TA share'), { target: { value: '40' } });
    expect(screen.queryByLabelText('Corporate share')).toBeNull();
    expect(screen.getByText(/Must total 100%/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('BSS share'), { target: { value: '60' } });
    expect(screen.getByText(/Total 100% · OK/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.find((c) => c.url.endsWith('/alloc'))?.body).toEqual({ alloc: { ta: 0.4, bss: 0.6 } }));
  });
});

describe('ChecksPanel notes', () => {
  it('offers a note on a profit difference, not on a hard check, and saves it', async () => {
    renderIt(<ChecksPanel bookId="b1" month="2026-04" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Explain with a note' }));
    expect(screen.getAllByRole('button', { name: /note/i })).toHaveLength(1);
    fireEvent.change(screen.getByLabelText('Note for Profit vs Tally net profit'), { target: { value: 'Provision after export' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save note' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ checkNotes: { net_profit: 'Provision after export' } }));
  });

  it('saves the Tally net profit typed with commas', async () => {
    renderIt(<ChecksPanel bookId="b1" month="2026-04" />);
    fireEvent.change(await screen.findByLabelText('Net profit in Tally for the month'), { target: { value: '93,82,339' } });
    fireEvent.click(screen.getByRole('button', { name: 'Check' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ tallyNetProfit: 9382339 }));
  });
});
