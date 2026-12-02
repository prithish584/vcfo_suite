import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SkippedFileDto, StagedUploadDto } from '@/lib/mis/wire';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

/**
 * The header's "Upload data" menu and the Dashboard cards it feeds: one staged result per upload
 * read, each with Apply, the set-up-once cards and the month's files. Rendered together, sharing
 * the staged list the way the MIS page does. `fetch` is stubbed.
 */

const toast = vi.hoisted(() => ({ toastError: vi.fn(), toastInfo: vi.fn(), toastSuccess: vi.fn() }));
vi.mock('@/lib/toast-errors', () => toast);
const { DataCards } = await import('./DataCards');
const { UploadMenu } = await import('./UploadMenu');

const LINE = { id: 'l1', code: 'TA', name: 'TA', kind: 'line', sort: 0 };
const HEAD = { id: 'h1', name: 'Legal & Professional', type: 'overhead', serviceLineId: null, sort: 0 };
const calls: Array<{ url: string; method: string; body: unknown }> = [];

const TB_STAGED = {
  upload: {
    id: 'up1',
    kind: 'tb',
    fileName: 'tb.xlsx',
    sheetName: 'TB',
    status: 'staged',
    stats: { rows: 188, periodText: '1-Apr-26 to 30-Apr-26', debit: 10, credit: 10 },
    createdAt: '',
    appliedAt: null,
  },
  month: '2026-04',
  unmappedLedgers: ['Stray'],
};
/** A sales file for the page month and a timesheet for the month after, as one zip can hold. */
const SALES_STAGED = {
  upload: {
    id: 'up2',
    kind: 'sales',
    fileName: 'sales.xlsx',
    sheetName: null,
    status: 'staged',
    stats: { rows: 12, revenueSource: 'tally', parties: [{ name: 'Client A', revenue: 500 }], total: 500 },
    createdAt: '',
    appliedAt: null,
  },
  month: '2026-04',
};
const TIMESHEET_STAGED = {
  upload: {
    id: 'up3',
    kind: 'timesheet',
    fileName: 'pay register.xlsx',
    sheetName: null,
    status: 'staged',
    stats: { rows: 63, columns: 9, gross: 100, hours: 9000, files: ['pay register.xlsx', 'timesheet.xlsx'] },
    createdAt: '',
    appliedAt: null,
  },
  month: '2026-05',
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
const ACCOUNTS = 'Choose the Tally or Zoho Books files, or one zip holding them';
const ENTOMO = 'Choose the entomo pay register and timesheet files together, or one zip holding them';

function Harness() {
  const [staged, setStaged] = useState<StagedUploadDto[]>([]);
  const [skipped, setSkipped] = useState<SkippedFileDto[]>([]);
  return (
    <>
      <UploadMenu
        bookId="b1"
        month="2026-04"
        onStaged={(list, left) => {
          setStaged(list);
          setSkipped(left);
        }}
      />
      <DataCards
        bookId="b1"
        month="2026-04"
        staged={staged}
        onStagedRemove={(id) => setStaged((list) => list.filter((s) => s.upload.id !== id))}
        skipped={skipped}
        onSkippedDismiss={() => setSkipped([])}
        onOpenMonth={onOpenMonth}
      />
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

/** Answers the import with `body`; every other call falls through to the stub. */
const answering =
  (body: unknown, status = 201) =>
  (url: string, init?: RequestInit) =>
    url.endsWith('/uploads') && init?.method === 'POST' ? new Response(JSON.stringify(body), { status }) : undefined;

/** The staged cards on screen, by title, in order. Nothing else in these tests is a card. */
const cards = () => screen.queryAllByRole('region').map((el) => el.getAttribute('aria-label'));
/** The Apply and Discard calls made so far, in order. */
const settled = () => calls.filter((c) => c.url.startsWith('/api/mis/uploads/')).map((c) => `${c.method} ${c.url}`);

afterEach(() => {
  vi.unstubAllGlobals();
  onOpenMonth.mockReset();
  for (const fn of Object.values(toast)) fn.mockReset();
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
    // Each import says what its file window takes.
    expect(screen.getByRole('menuitem', { name: /^Import Tally \/ Zoho Books Excel/ }).textContent).toContain('One or two files, or one zip');
    expect(screen.getByRole('menuitem', { name: /^Import entomo Excel/ }).textContent).toContain('Both files, or one zip');
    expect(await screen.findByText('TB ✓ TB Apr.xlsx')).toBeTruthy();
    expect(screen.getByText('✓ entomo Apr.xlsx')).toBeTruthy();
  });

  it('Import Tally / Zoho Books Excel sends the file as accounts for the page month, CSV allowed', async () => {
    stub();
    renderStrip();
    const input = (await screen.findByLabelText(ACCOUNTS)) as HTMLInputElement;
    expect([input.accept, input.multiple]).toEqual(['.xlsx,.xls,.csv,.zip', true]);
    fireEvent.change(input, { target: { files: [new File(['x'], 'tb.xlsx')] } });
    expect(await screen.findByText('188 ledgers · 1-Apr-26 to 30-Apr-26')).toBeTruthy();
    expect([posted()!.get('kind'), posted()!.get('month'), posted()!.get('source'), posted()!.get('file2')]).toEqual(['accounts', '2026-04', null, null]);
    // One upload is one card, titled with what it is, and no Apply all row.
    expect(cards()).toEqual(['Trial balance']);
    expect(screen.queryByText(/files read/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Apply to Apr-26' }));
    await waitFor(() => expect(calls.some((c) => c.url === '/api/mis/uploads/up1/apply')).toBe(true));
    await waitFor(() => expect(cards()).toEqual([]));
    expect(toast.toastSuccess).toHaveBeenCalledWith('Applied to Apr-26');
  });

  it('one zip from the Tally / Zoho Books import goes up alone as accounts', async () => {
    stub();
    renderStrip();
    fireEvent.change(await screen.findByLabelText(ACCOUNTS), { target: { files: [new File(['x'], 'april.zip')] } });
    await waitFor(() => expect(posted()).toBeTruthy());
    expect([(posted()!.get('file') as File).name, posted()!.get('file2'), posted()!.get('kind'), posted()!.get('month')]).toEqual(['april.zip', null, 'accounts', '2026-04']);
  });

  it('the trial balance and the sales file picked together go up as file and file2', async () => {
    stub();
    renderStrip();
    fireEvent.change(await screen.findByLabelText(ACCOUNTS), { target: { files: [new File(['x'], 'tb.xlsx'), new File(['y'], 'sales.csv')] } });
    await waitFor(() => expect(posted()).toBeTruthy());
    expect([(posted()!.get('file') as File).name, (posted()!.get('file2') as File).name, posted()!.get('kind'), posted()!.get('month')]).toEqual(['tb.xlsx', 'sales.csv', 'accounts', '2026-04']);
  });

  it('the Tally / Zoho Books import refuses three files, and a zip beside another file, before sending', async () => {
    stub();
    renderStrip();
    const input = await screen.findByLabelText(ACCOUNTS);
    fireEvent.change(input, { target: { files: ['a', 'b', 'c'].map((n) => new File(['x'], `${n}.xlsx`)) } });
    expect(toast.toastError).toHaveBeenLastCalledWith('Too many files', 'Pick one zip, or the files themselves, up to two.');
    fireEvent.change(input, { target: { files: [new File(['x'], 'april.zip'), new File(['y'], 'tb.xlsx')] } });
    expect(toast.toastError).toHaveBeenLastCalledWith('A zip goes up on its own', 'Pick one zip, or the files themselves, up to two.');
    await new Promise((r) => setTimeout(r, 20));
    expect(posted()).toBeUndefined();
  });

  it('an import that reads several files shows a card for each, in order, and names the files left out in one toast', async () => {
    stub(
      {},
      answering({
        ...TB_STAGED,
        others: [SALES_STAGED, TIMESHEET_STAGED],
        skipped: [
          { fileName: 'notes.xlsx', error: 'not_accounts_file' },
          { fileName: 'old pay.xlsx', error: 'need_timesheet_file' },
        ],
      }),
    );
    renderStrip();
    fireEvent.change(await screen.findByLabelText(ACCOUNTS), { target: { files: [new File(['x'], 'april.zip')] } });
    await waitFor(() => expect(cards()).toEqual(['Trial balance', 'Client sales', 'Salaries and hours']));
    expect(screen.queryByText('Last upload')).toBeNull();
    expect(screen.getByText('3 files read')).toBeTruthy();
    expect(screen.getByText('188 ledgers · 1-Apr-26 to 30-Apr-26')).toBeTruthy();
    expect(screen.getByText('Tally sales register · 1 clients · 12 rows')).toBeTruthy();
    expect(screen.getByText('63 employees · 9 client columns · pay register.xlsx + timesheet.xlsx')).toBeTruthy();
    // Each card is for its own month: the timesheet in the zip is for May.
    expect(screen.getAllByRole('button', { name: 'Apply to Apr-26' })).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Apply to May-26' })).toBeTruthy();
    expect(toast.toastInfo).toHaveBeenCalledTimes(1);
    const [title, detail] = toast.toastInfo.mock.calls[0];
    expect(title).toBe('2 files in the zip were left out');
    expect(detail).toMatch(/^notes\.xlsx: This is not a Tally or Zoho Books file MIS can read\..* old pay\.xlsx: This is the pay register\./);
    expect(toast.toastError).not.toHaveBeenCalled();
    // The toast goes after a few seconds, so the files left out also stay named above the cards.
    const note = screen.getByRole('status', { name: 'Files left out' });
    expect(note.textContent).toContain('2 files were left out');
    expect(note.textContent).toContain('notes.xlsx: This is not a Tally or Zoho Books file MIS can read.');
    expect(note.textContent).toContain('old pay.xlsx: This is the pay register.');
    // Applying a card leaves the note; Dismiss takes it away.
    fireEvent.click(screen.getByRole('button', { name: 'Apply to May-26' }));
    await waitFor(() => expect(cards()).toEqual(['Trial balance', 'Client sales']));
    expect(screen.getByRole('status', { name: 'Files left out' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByRole('status', { name: 'Files left out' })).toBeNull();
  });

  it('an import with nothing left out shows no toast, and one file left out is named in the singular', async () => {
    let skipped: Array<{ fileName: string; error: string }> = [];
    stub({}, (url, init) => answering({ ...TB_STAGED, others: [SALES_STAGED], skipped })(url, init));
    renderStrip();
    fireEvent.change(await screen.findByLabelText(ACCOUNTS), { target: { files: [new File(['x'], 'tb.xlsx'), new File(['y'], 'sales.xlsx')] } });
    await waitFor(() => expect(cards()).toEqual(['Trial balance', 'Client sales']));
    expect(toast.toastInfo).not.toHaveBeenCalled();
    skipped = [{ fileName: 'zoho tb.xlsx', error: 'zoho_tb_not_supported' }];
    fireEvent.change(screen.getByLabelText(ENTOMO), { target: { files: [new File(['x'], 'april.zip')] } });
    await waitFor(() => expect(toast.toastInfo).toHaveBeenCalledWith('1 file in the zip was left out', expect.stringMatching(/^zoho tb\.xlsx: This is a Zoho Books trial balance\./)));
  });

  it('Apply all applies every staged upload in order and clears the list', async () => {
    stub({}, answering({ ...TB_STAGED, others: [SALES_STAGED, TIMESHEET_STAGED] }));
    renderStrip();
    fireEvent.change(await screen.findByLabelText(ACCOUNTS), { target: { files: [new File(['x'], 'april.zip')] } });
    fireEvent.click(await screen.findByRole('button', { name: 'Apply all' }));
    await waitFor(() => expect(cards()).toEqual([]));
    expect(settled()).toEqual(['POST /api/mis/uploads/up1/apply', 'POST /api/mis/uploads/up2/apply', 'POST /api/mis/uploads/up3/apply']);
    expect(screen.queryByText(/files read/)).toBeNull();
    await waitFor(() => expect(toast.toastSuccess).toHaveBeenCalledWith('Applied to Apr-26, May-26'));
    expect(toast.toastSuccess).toHaveBeenCalledTimes(1);
  });

  it('Apply all stops at the first upload that fails and keeps the ones not applied yet', async () => {
    stub({}, (url, init) =>
      url === '/api/mis/uploads/up2/apply' ? new Response(JSON.stringify({ error: 'discarded' }), { status: 400 }) : answering({ ...TB_STAGED, others: [SALES_STAGED, TIMESHEET_STAGED] })(url, init),
    );
    renderStrip();
    fireEvent.change(await screen.findByLabelText(ACCOUNTS), { target: { files: [new File(['x'], 'april.zip')] } });
    fireEvent.click(await screen.findByRole('button', { name: 'Apply all' }));
    await waitFor(() => expect(toast.toastError).toHaveBeenCalledWith('Could not apply', 'This upload was set aside. Upload the file again.'));
    expect(settled()).toEqual(['POST /api/mis/uploads/up1/apply', 'POST /api/mis/uploads/up2/apply']);
    expect(cards()).toEqual(['Client sales', 'Salaries and hours']);
    expect(screen.getByText('2 files read')).toBeTruthy();
    expect(toast.toastSuccess).toHaveBeenCalledWith('Applied to Apr-26');
    // The run is over, so what is left can be tried again.
    await waitFor(() => expect((screen.getByRole('button', { name: 'Apply all' }) as HTMLButtonElement).disabled).toBe(false));
  });

  it('Apply on one card removes that card only, naming the month it was for', async () => {
    stub({}, answering({ ...TB_STAGED, others: [TIMESHEET_STAGED] }));
    renderStrip();
    fireEvent.change(await screen.findByLabelText(ACCOUNTS), { target: { files: [new File(['x'], 'april.zip')] } });
    fireEvent.click(await screen.findByRole('button', { name: 'Apply to May-26' }));
    await waitFor(() => expect(cards()).toEqual(['Trial balance']));
    expect(settled()).toEqual(['POST /api/mis/uploads/up3/apply']);
    expect(toast.toastSuccess).toHaveBeenCalledWith('Applied to May-26');
    // One card left needs no Apply all row.
    expect(screen.queryByText(/files read/)).toBeNull();
  });

  it('Discard on one card removes that card only, and Discard all sets the rest aside in order', async () => {
    stub({}, answering({ ...TB_STAGED, others: [SALES_STAGED, TIMESHEET_STAGED] }));
    renderStrip();
    fireEvent.change(await screen.findByLabelText(ACCOUNTS), { target: { files: [new File(['x'], 'april.zip')] } });
    await waitFor(() => expect(cards()).toHaveLength(3));
    fireEvent.click(screen.getAllByRole('button', { name: 'Discard' })[1]);
    await waitFor(() => expect(cards()).toEqual(['Trial balance', 'Salaries and hours']));
    await waitFor(() => expect((screen.getByRole('button', { name: 'Discard all' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Discard all' }));
    await waitFor(() => expect(cards()).toEqual([]));
    expect(settled()).toEqual(['DELETE /api/mis/uploads/up2', 'DELETE /api/mis/uploads/up1', 'DELETE /api/mis/uploads/up3']);
    expect(toast.toastSuccess).not.toHaveBeenCalled();
  });

  it('a Zoho Books trial balance is refused with a plain message', async () => {
    stub({}, (url, init) => (url.endsWith('/uploads') && init?.method === 'POST' ? new Response(JSON.stringify({ error: 'zoho_tb_not_supported' }), { status: 400 }) : undefined));
    renderStrip();
    fireEvent.change(await screen.findByLabelText(ACCOUNTS), { target: { files: [new File(['x'], 'zoho tb.xlsx')] } });
    await waitFor(() => expect(toast.toastError).toHaveBeenCalledWith('The file could not be read', expect.stringMatching(/Zoho Books trial balance/)));
  });

  it('Import entomo Excel sends one file as a timesheet for the page month', async () => {
    stub();
    renderStrip();
    const input = (await screen.findByLabelText(ENTOMO)) as HTMLInputElement;
    expect(input.multiple).toBe(true);
    fireEvent.change(input, { target: { files: [new File(['x'], 'ts.xlsx')] } });
    await waitFor(() => expect(posted()).toBeTruthy());
    expect([posted()!.get('kind'), posted()!.get('month'), posted()!.get('file2')]).toEqual(['timesheet', '2026-04', null]);
  });

  it('the pay register and the timesheet picked together go up as file and file2', async () => {
    stub();
    renderStrip();
    fireEvent.change(await screen.findByLabelText(ENTOMO), { target: { files: [new File(['x'], 'pay register.xlsx'), new File(['y'], 'timesheet comprehensive.xlsx')] } });
    await waitFor(() => expect(posted()).toBeTruthy());
    expect([(posted()!.get('file') as File).name, (posted()!.get('file2') as File).name, posted()!.get('kind'), posted()!.get('month')]).toEqual([
      'pay register.xlsx',
      'timesheet comprehensive.xlsx',
      'timesheet',
      '2026-04',
    ]);
  });

  it('three files are refused with a message and nothing is sent', async () => {
    stub();
    renderStrip();
    fireEvent.change(await screen.findByLabelText(ENTOMO), { target: { files: ['a', 'b', 'c'].map((n) => new File(['x'], `${n}.xlsx`)) } });
    expect(toast.toastError).toHaveBeenCalledWith('Too many files', 'Pick one zip, or the files themselves, up to two.');
    await new Promise((r) => setTimeout(r, 20));
    expect(posted()).toBeUndefined();
  });

  it('one zip holding the files goes up alone as file, and a zip beside other files is refused', async () => {
    stub();
    renderStrip();
    const input = (await screen.findByLabelText(ENTOMO)) as HTMLInputElement;
    expect(input.accept).toBe('.xlsx,.xls,.zip');
    fireEvent.change(input, { target: { files: [new File(['x'], 'entomo.zip'), new File(['y'], 'pay register.xlsx')] } });
    expect(toast.toastError).toHaveBeenCalledWith('A zip goes up on its own', 'Pick one zip, or the files themselves, up to two.');
    await new Promise((r) => setTimeout(r, 20));
    expect(posted()).toBeUndefined();
    fireEvent.change(input, { target: { files: [new File(['x'], 'entomo.ZIP')] } });
    await waitFor(() => expect(posted()).toBeTruthy());
    expect([(posted()!.get('file') as File).name, posted()!.get('file2'), posted()!.get('kind'), posted()!.get('month')]).toEqual(['entomo.ZIP', null, 'timesheet', '2026-04']);
  });

  it('the pay register alone asks for the timesheet, and a wrong month names the month on screen', async () => {
    let error = 'need_timesheet_file';
    stub({}, (url, init) => (url.endsWith('/uploads') && init?.method === 'POST' ? new Response(JSON.stringify({ error }), { status: 400 }) : undefined));
    renderStrip();
    fireEvent.change(await screen.findByLabelText(ENTOMO), { target: { files: [new File(['x'], 'pay.xlsx')] } });
    await waitFor(() => expect(toast.toastError).toHaveBeenCalledWith('The file could not be read', expect.stringMatching(/Pick the Timesheet Comprehensive file together with it/)));
    error = 'no_hours_in_month';
    fireEvent.change(screen.getByLabelText(ENTOMO), { target: { files: [new File(['x'], 'pay.xlsx'), new File(['y'], 'ts.xlsx')] } });
    await waitFor(() => expect(toast.toastError).toHaveBeenCalledWith('The files could not be read', expect.stringMatching(/Neither file has figures for Apr-26/)));
  });

  it('the staged timesheet warns when hours still in draft in entomo were counted', async () => {
    const staged = {
      upload: {
        id: 'up2',
        kind: 'timesheet',
        fileName: 'pay register.xlsx',
        sheetName: null,
        status: 'staged',
        stats: { rows: 63, columns: 9, gross: 100, hours: 9000, files: ['pay register.xlsx', 'timesheet.xlsx'], draft: { entries: 14, hours: 112 } },
        createdAt: '',
        appliedAt: null,
      },
      month: '2026-04',
    };
    stub({}, (url, init) => (url.endsWith('/uploads') && init?.method === 'POST' ? new Response(JSON.stringify(staged), { status: 201 }) : undefined));
    renderStrip();
    fireEvent.change(await screen.findByLabelText(ENTOMO), { target: { files: [new File(['x'], 'pay register.xlsx'), new File(['y'], 'timesheet.xlsx')] } });
    expect(await screen.findByText('14 timesheet entries (112 hours) were still in draft in entomo and were counted.')).toBeTruthy();
    expect(screen.getByText('63 employees · 9 client columns · pay register.xlsx + timesheet.xlsx')).toBeTruthy();
  });

  it('a file for another month offers to open that month', async () => {
    stub({}, (url, init) => (url.endsWith('/uploads') && init?.method === 'POST' ? new Response(JSON.stringify({ ...TB_STAGED, month: '2026-05' }), { status: 201 }) : undefined));
    renderStrip();
    fireEvent.change(await screen.findByLabelText(ACCOUNTS), { target: { files: [new File(['x'], 'tb.xlsx')] } });
    expect(await screen.findByText(/This file is for May-26\./)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open May-26' }));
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
        ? new Response(
            JSON.stringify({
              uploads: [
                {
                  id: 'z1',
                  kind: 'timesheet',
                  fileName: 'Cost centre.xlsx',
                  sheetName: null,
                  status: 'applied',
                  stats: { rows: 2, source: 'zoho' },
                  createdAt: '2026-12-01T02:00:00Z',
                  appliedAt: null,
                },
              ],
            }),
          )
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
