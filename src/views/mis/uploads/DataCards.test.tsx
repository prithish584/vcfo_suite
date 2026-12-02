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
  it('the menu has two imports, one per platform, each naming the applied files', async () => {
    stub({
      uploads: {
        tb: { id: 'b1', kind: 'tb', fileName: 'TB Apr.xlsx', sheetName: null, status: 'applied', stats: { rows: 2 }, createdAt: '', appliedAt: '' },
        timesheet: { id: 't1', kind: 'timesheet', fileName: 'entomo Apr.xlsx', sheetName: 'APR', status: 'applied', stats: { rows: 2 }, createdAt: '', appliedAt: '' },
        sales: null,
      },
    });
    renderStrip();
    await openMenu();
    for (const name of ['Import Tally / Zoho Books Excel', 'Import entomo Excel', 'Files this month']) expect(await screen.findByRole('menuitem', { name: new RegExp(`^${name}`) })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: /Sync from Zoho|Upload Zoho export/ })).toBeNull();
    expect(await screen.findByText('TB ✓ TB Apr.xlsx')).toBeTruthy();
    expect(screen.getByText('✓ entomo Apr.xlsx')).toBeTruthy();
  });

  it('Import Tally / Zoho Books Excel sends the file as accounts for the page month, CSV allowed', async () => {
    stub();
    renderStrip();
    const input = (await screen.findByLabelText('Choose a Tally or Zoho Books Excel file')) as HTMLInputElement;
    expect(input.accept).toBe('.xlsx,.xls,.csv');
    fireEvent.change(input, { target: { files: [new File(['x'], 'tb.xlsx')] } });
    expect(await screen.findByText('188 ledgers · 1-Apr-26 to 30-Apr-26')).toBeTruthy();
    expect([posted()!.get('kind'), posted()!.get('month'), posted()!.get('source')]).toEqual(['accounts', '2026-04', null]);
    fireEvent.click(screen.getByRole('button', { name: 'Apply to Apr-26' }));
    await waitFor(() => expect(calls.some((c) => c.url === '/api/mis/uploads/up1/apply')).toBe(true));
  });

  it('a Zoho Books trial balance is refused with a plain message', async () => {
    stub({}, (url, init) => (url.endsWith('/uploads') && init?.method === 'POST' ? new Response(JSON.stringify({ error: 'zoho_tb_not_supported' }), { status: 400 }) : undefined));
    renderStrip();
    fireEvent.change(await screen.findByLabelText('Choose a Tally or Zoho Books Excel file'), { target: { files: [new File(['x'], 'zoho tb.xlsx')] } });
    await waitFor(() => expect(toast.toastError).toHaveBeenCalledWith('The file could not be read', expect.stringMatching(/Zoho Books trial balance/)));
  });

  it('Import entomo Excel sends a timesheet for the page month', async () => {
    stub();
    renderStrip();
    fireEvent.change(await screen.findByLabelText('Choose the entomo Excel file'), { target: { files: [new File(['x'], 'ts.xlsx')] } });
    await waitFor(() => expect(posted()).toBeTruthy());
    expect([posted()!.get('kind'), posted()!.get('month')]).toEqual(['timesheet', '2026-04']);
  });

  it('a file for another month offers to open that month', async () => {
    stub({}, (url, init) => (url.endsWith('/uploads') && init?.method === 'POST' ? new Response(JSON.stringify({ ...TB_STAGED, month: '2026-05' }), { status: 201 }) : undefined));
    renderStrip();
    fireEvent.change(await screen.findByLabelText('Choose a Tally or Zoho Books Excel file'), { target: { files: [new File(['x'], 'tb.xlsx')] } });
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

  it('Files this month lists the files, marking ones that came from Zoho', async () => {
    stub({}, (url) =>
      url.includes('/uploads?')
        ? new Response(JSON.stringify({ uploads: [{ id: 'z1', kind: 'timesheet', fileName: 'Cost centre.xlsx', sheetName: null, status: 'applied', stats: { rows: 2, source: 'zoho' }, createdAt: '2026-12-01T02:00:00Z', appliedAt: null }] }))
        : undefined,
    );
    renderStrip();
    await openMenu();
    fireEvent.click(await screen.findByRole('menuitem', { name: /Files this month/ }));
    expect(await screen.findByText('Files for Apr-26')).toBeTruthy();
    expect(screen.getByText('Cost centre.xlsx')).toBeTruthy();
    expect(screen.getByText('From Zoho')).toBeTruthy();
  });
});
