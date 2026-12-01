import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StagedUploadDto } from '@/lib/mis/wire';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

/**
 * The header's "Upload data" menu and the Dashboard cards it feeds: the staged result with Apply,
 * the set-up-once cards and the month's files. Rendered together, sharing the staged file the way
 * the MIS page does. `fetch` is stubbed.
 */

const toast = vi.hoisted(() => ({ toastError: vi.fn(), toastSuccess: vi.fn() }));
vi.mock('@/lib/toast-errors', () => toast);
const { DataCards } = await import('./DataCards');
const { UploadMenu } = await import('./UploadMenu');

const LINE = { id: 'l1', code: 'TA', name: 'TA', kind: 'line', sort: 0 };
const HEAD = { id: 'h1', name: 'Legal & Professional', type: 'overhead', serviceLineId: null, sort: 0 };
const calls: Array<{ url: string; method: string; body: unknown }> = [];

const TB_STAGED = {
  upload: { id: 'up1', kind: 'tb', fileName: 'tb.xlsx', sheetName: 'TB', status: 'staged', stats: { rows: 188, periodText: '1-Apr-26 to 30-Apr-26', debit: 10, credit: 10 }, createdAt: '', appliedAt: null },
  month: '2026-04',
  unmappedLedgers: ['Stray'],
};

function stub(draftOver: object = {}, extra?: (url: string, init?: RequestInit) => Response | undefined) {
  calls.length = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, method: init?.method ?? 'GET', body: init?.body });
      const own = extra?.(url, init);
      if (own) return own;
      const ok = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
      if (url.includes('/setup')) return ok({ serviceLines: [LINE], reportHeads: [HEAD], ledgerMap: {}, columns: [] });
      if (url.includes('/uploads?')) return ok({ uploads: [] });
      if (url.endsWith('/uploads') && init?.method === 'POST') return ok(TB_STAGED, 201);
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

const onOpenMonth = vi.fn();

function Harness() {
  const [staged, setStaged] = useState<StagedUploadDto | null>(null);
  return (
    <>
      <UploadMenu bookId="b1" month="2026-04" onStaged={setStaged} />
      <DataCards bookId="b1" month="2026-04" staged={staged} onStagedChange={setStaged} onOpenMonth={onOpenMonth} />
    </>
  );
}

function renderStrip() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <Harness />
    </QueryClientProvider>,
  );
}

/** Opens the Upload data menu the way a keyboard does (jsdom has no pointer events for Radix). */
async function openMenu() {
  fireEvent.keyDown(await screen.findByRole('button', { name: /Upload data/ }), { key: 'Enter' });
}

const posted = () => calls.find((c) => c.method === 'POST' && c.url.endsWith('/uploads'))?.body as FormData | undefined;

afterEach(() => {
  vi.unstubAllGlobals();
  onOpenMonth.mockReset();
});

describe('Upload data and the cards it raises', () => {
  it('one menu holds every upload, grouped by kind, each group naming the applied file', async () => {
    stub({
      uploads: {
        tb: null,
        timesheet: { id: 't1', kind: 'timesheet', fileName: 'entomo Apr.xlsx', sheetName: 'APR', status: 'applied', stats: { rows: 2 }, createdAt: '', appliedAt: '' },
        sales: null,
      },
    });
    renderStrip();
    await openMenu();
    for (const name of ['Upload entomo', 'Upload Zoho export', 'Sync from Zoho', 'Upload Tally$', 'Upload Tally sales register', 'Upload Zoho sales export', 'Files this month'])
      expect(await screen.findByRole('menuitem', { name: new RegExp(`^${name}`) })).toBeTruthy();
    expect(await screen.findByText('✓ entomo Apr.xlsx')).toBeTruthy();
    expect(screen.getAllByText('Nothing yet')).toHaveLength(2);
    expect(screen.queryByText(/Data for/)).toBeNull();
  });

  it('Client revenue takes a Tally sales register or a Zoho export for the page month', async () => {
    stub();
    renderStrip();
    const zoho = (await screen.findByLabelText('Choose Zoho Books sales export')) as HTMLInputElement;
    expect(zoho.accept).toBe('.xlsx,.xls,.csv');
    fireEvent.change(zoho, { target: { files: [new File(['x'], 'sales.csv')] } });
    await waitFor(() => expect(posted()?.get('kind')).toBe('sales'));
    expect(posted()!.get('month')).toBe('2026-04');
    expect(posted()!.get('source')).toBeNull();
  });

  it('uploads a trial balance from Upload Tally, shows what it found, and applies it', async () => {
    stub();
    renderStrip();
    fireEvent.change(await screen.findByLabelText('Choose Tally trial balance'), { target: { files: [new File(['x'], 'tb.xlsx')] } });
    expect(await screen.findByText('188 ledgers · 1-Apr-26 to 30-Apr-26')).toBeTruthy();
    expect(screen.getByText('Debit equals credit')).toBeTruthy();
    expect(posted()!.get('kind')).toBe('tb');
    expect(posted()!.get('source')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Apply to Apr-26' }));
    await waitFor(() => expect(calls.some((c) => c.url === '/api/mis/uploads/up1/apply')).toBe(true));
    await waitFor(() => expect(screen.queryByText('188 ledgers · 1-Apr-26 to 30-Apr-26')).toBeNull());
  });

  it('Upload entomo sends a timesheet for the page month as an upload', async () => {
    stub();
    renderStrip();
    fireEvent.change(await screen.findByLabelText('Choose entomo report'), { target: { files: [new File(['x'], 'ts.xlsx')] } });
    await waitFor(() => expect(posted()).toBeTruthy());
    expect([posted()!.get('kind'), posted()!.get('month'), posted()!.get('source')]).toEqual(['timesheet', '2026-04', 'upload']);
  });

  it('Upload Zoho export sends the same sheet with source=zoho', async () => {
    stub();
    renderStrip();
    fireEvent.change(await screen.findByLabelText('Choose Zoho export'), { target: { files: [new File(['x'], 'zoho.xlsx')] } });
    await waitFor(() => expect(posted()).toBeTruthy());
    expect([posted()!.get('kind'), posted()!.get('month'), posted()!.get('source')]).toEqual(['timesheet', '2026-04', 'zoho']);
  });

  it('a file for another month offers to open that month', async () => {
    stub({}, (url, init) => (url.endsWith('/uploads') && init?.method === 'POST' ? new Response(JSON.stringify({ ...TB_STAGED, month: '2026-05' }), { status: 201 }) : undefined));
    renderStrip();
    fireEvent.change(await screen.findByLabelText('Choose Tally trial balance'), { target: { files: [new File(['x'], 'tb.xlsx')] } });
    fireEvent.click(await screen.findByRole('button', { name: 'Open May-26' }));
    expect(onOpenMonth).toHaveBeenCalledWith('2026-05');
  });

  it('shows a card for each kind of new thing in the applied files', async () => {
    stub({
      snapshot: { checks: [], statement: { unmapped: [{ ledger: 'Stray Ledger', monthAmount: 5, closingSigned: 0 }] } },
      unmatched: [{ sourceRow: 3, rawCode: null, rawName: 'New Person', gross: 50000, timesheetHours: 152, hours: {} }],
      newColumns: ['Client Z'],
    });
    renderStrip();
    expect(await screen.findByText('New ledgers to map')).toBeTruthy();
    expect(screen.getByText('Stray Ledger')).toBeTruthy();
    expect(screen.getByText('New employee found')).toBeTruthy();
    expect(screen.getByText('New Person')).toBeTruthy();
    expect(screen.getByText('New client columns')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Report head for Stray Ledger'), { target: { value: 'h1' } });
    fireEvent.click(screen.getByRole('button', { name: /Save 1 mappings/ }));
    await waitFor(() => expect(calls.find((c) => c.url.includes('/ledger-map'))?.body).toBe(JSON.stringify({ entries: [{ ledger: 'Stray Ledger', headId: 'h1' }] })));
  });

  it('offers the set-up import to the manager while the book has no report heads', async () => {
    stub({}, (url) => (url.includes('/setup') ? new Response(JSON.stringify({ serviceLines: [], reportHeads: [], ledgerMap: {}, columns: [] })) : undefined));
    renderStrip();
    expect(await screen.findByText("Set up from the client's existing MIS workbook")).toBeTruthy();
  });

  it('Sync from Zoho says when Zoho is not set up; Files this month lists the files and marks Zoho ones', async () => {
    stub({}, (url) => {
      if (url.includes('/zoho-sync')) return new Response(JSON.stringify({ error: 'zoho_not_set_up' }), { status: 409 });
      if (url.includes('/uploads?'))
        return new Response(
          JSON.stringify({ uploads: [{ id: 'z1', kind: 'timesheet', fileName: 'Cost centre.xlsx', sheetName: null, status: 'applied', stats: { rows: 2, source: 'zoho' }, createdAt: '2026-12-01T02:00:00Z', appliedAt: null }] }),
        );
      return undefined;
    });
    renderStrip();
    await openMenu();
    fireEvent.click(await screen.findByRole('menuitem', { name: /Sync from Zoho/ }));
    await waitFor(() => expect(toast.toastError).toHaveBeenCalledWith('Zoho sync is not ready', expect.stringMatching(/Zoho is not set up for this client yet/)));
    expect(calls.find((c) => c.url.includes('/zoho-sync'))).toMatchObject({ url: '/api/mis/books/b1/months/2026-04/zoho-sync', method: 'POST' });
    await openMenu();
    fireEvent.click(await screen.findByRole('menuitem', { name: /Files this month/ }));
    expect(await screen.findByText('Files for Apr-26')).toBeTruthy();
    expect(screen.getByText('Cost centre.xlsx')).toBeTruthy();
    expect(screen.getByText('From Zoho')).toBeTruthy();
  });
});
