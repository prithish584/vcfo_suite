import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SkippedFileDto, StagedUploadDto } from '@/lib/mis/wire';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { misErrorText } from '@/hooks/use-mis';

/**
 * The header's "Upload data" panel and the Dashboard cards it feeds: one row and one button per
 * file, the staged result per upload read, each with Apply, the set-up-once cards and the month's
 * files. Rendered together, sharing the staged list the way the MIS page does. `fetch` is stubbed.
 */

const toast = vi.hoisted(() => ({
  toastError: vi.fn(),
  toastInfo: vi.fn(),
  toastSuccess: vi.fn(),
}));
vi.mock('@/lib/toast-errors', () => toast);
const { DataCards } = await import('./DataCards');
const { UploadMenu } = await import('./UploadMenu');

const LINE = { id: 'l1', code: 'TA', name: 'TA', kind: 'line', sort: 0 };
const HEAD = {
  id: 'h1',
  name: 'Legal & Professional',
  type: 'overhead',
  serviceLineId: null,
  sort: 0,
};
const calls: Array<{ url: string; method: string; body: unknown }> = [];

const TB_STAGED = {
  upload: {
    id: 'up1',
    kind: 'tb',
    fileName: 'tb.xlsx',
    sheetName: 'TB',
    status: 'staged',
    stats: {
      rows: 188,
      periodText: '1-Apr-26 to 30-Apr-26',
      debit: 10,
      credit: 10,
    },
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
    stats: {
      rows: 12,
      revenueSource: 'tally',
      parties: [{ name: 'Client A', revenue: 500 }],
      total: 500,
    },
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
    stats: {
      rows: 63,
      columns: 9,
      gross: 100,
      hours: 9000,
      files: ['pay register.xlsx', 'timesheet.xlsx'],
    },
    createdAt: '',
    appliedAt: null,
  },
  month: '2026-05',
};

const NO_ZOHO = {
  configured: false,
  connected: false,
  orgId: null,
  orgName: null,
  orgs: [],
  canChoose: false,
};
const applied = (id: string, kind: string, fileName: string, stats: object = {}) => ({
  id,
  kind,
  fileName,
  sheetName: null,
  status: 'applied',
  stats: { rows: 2, ...stats },
  createdAt: '',
  appliedAt: '',
});

function stub(draftOver: object = {}, extra?: (url: string, init?: RequestInit) => Response | undefined) {
  calls.length = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, method: init?.method ?? 'GET', body: init?.body });
      const own = extra?.(url, init);
      if (own) return own;
      const ok = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
      if (url.endsWith('/zoho')) return ok(NO_ZOHO);
      if (url.includes('/setup'))
        return ok({
          serviceLines: [LINE],
          reportHeads: [HEAD],
          ledgerMap: {},
          columns: [],
        });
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

/** Opens the Upload data panel once the month and the set-up have loaded (the button then counts the files in). */
async function openPanel() {
  fireEvent.click(await screen.findByRole('button', { name: /^Upload data · \d of 5 in$/ }));
  return screen.findByRole('dialog');
}

/** Opens the panel and picks `files` in the row's file window, by the input's label. */
async function pick(label: string, files: File[]) {
  if (!screen.queryByRole('dialog')) await openPanel();
  fireEvent.change(await screen.findByLabelText(label), { target: { files } });
}

const TB = 'Trial balance file';
const SALES = 'Client revenue file';
const PAY = 'Pay register file';
const TIMESHEET = 'Timesheet file';
const file = (name: string) => new File(['x'], name);

const row = (title: string) => within(screen.getByRole('listitem', { name: title }));
const posts = () => calls.filter((c) => c.method === 'POST' && c.url.endsWith('/uploads')).map((c) => c.body as FormData);
const posted = () => posts()[0];
/** The form's file names, kind and month, in that order. */
const sent = (fd: FormData) => [(fd.get('file') as File | null)?.name ?? null, (fd.get('file2') as File | null)?.name ?? null, fd.get('kind'), fd.get('month')];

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

describe('the Upload data panel', () => {
  it('lists the five files in their groups, each with its status and what is in', async () => {
    stub({
      uploads: {
        tb: applied('b1', 'tb', 'TB Apr.xlsx'),
        timesheet: applied('t1', 'timesheet', 'Timesheet Comprehensive Apr.xlsx', {
          files: ['Timesheet Comprehensive Apr.xlsx', 'Pay Register Apr.xlsx'],
        }),
        sales: null,
      },
    });
    renderStrip();
    expect(await screen.findByRole('button', { name: 'Upload data · 4 of 5 in' })).toBeTruthy();
    const dialog = await openPanel();
    expect(within(dialog).getByText('Files for April 2026')).toBeTruthy();
    expect(within(dialog).getByRole('progressbar', { name: 'Files in' }).getAttribute('aria-valuenow')).toBe('4');
    expect(
      within(dialog)
        .getAllByRole('group')
        .map((g) => g.getAttribute('aria-label')),
    ).toEqual(['Files for the month', 'Once per client', 'Every month · Accounts', 'Every month · entomo (salaries and hours)']);
    expect(
      within(dialog)
        .getAllByRole('listitem')
        .map((li) => li.getAttribute('aria-label')),
    ).toEqual(['MIS set-up workbook', 'Trial balance', 'Client revenue', 'Pay register', 'Timesheet']);
    expect(row('MIS set-up workbook').getByText('Done')).toBeTruthy();
    expect(row('MIS set-up workbook').getByText('✓ 1 report head · 0 ledgers mapped')).toBeTruthy();
    expect(row('Trial balance').getByText('✓ TB Apr.xlsx')).toBeTruthy();
    expect(
      row('Trial balance').getByRole('button', {
        name: 'Replace: Trial balance',
      }),
    ).toBeTruthy();
    // The rows carry no explanation of the files any more (owner, 3 Dec 2026): no "what it gives", no "From:".
    for (const name of ['MIS set-up workbook', 'Trial balance', 'Client revenue', 'Pay register', 'Timesheet']) {
      expect(row(name).queryByText(/^From:/)).toBeNull();
    }
    expect(within(dialog).queryByText(/2\. Mapping/)).toBeNull();
    expect(within(dialog).queryByText(/whole P&L and cash/)).toBeNull();
    expect(within(dialog).queryByText(/Revenue per client:/)).toBeNull();
    expect(row('Client revenue').getByText('Needed')).toBeTruthy();
    expect(
      row('Client revenue').getByRole('button', {
        name: 'Upload: Client revenue',
      }),
    ).toBeTruthy();
    // The file named like a pay register is shown on the pay register's row, whatever the order.
    expect(row('Pay register').getByText('✓ Pay Register Apr.xlsx')).toBeTruthy();
    expect(row('Timesheet').getByText('✓ Timesheet Comprehensive Apr.xlsx')).toBeTruthy();
  });

  it('an older single allocation sheet counts as both entomo files, and someone who does not manage the book only sees the set-up status', async () => {
    stub(
      {
        manages: false,
        uploads: {
          tb: null,
          sales: null,
          timesheet: applied('t1', 'timesheet', 'Cost centre allocation.xlsx'),
        },
      },
      (url) =>
        url.includes('/setup')
          ? new Response(
              JSON.stringify({
                serviceLines: [],
                reportHeads: [],
                ledgerMap: {},
                columns: [],
              }),
            )
          : undefined,
    );
    renderStrip();
    expect(await screen.findByRole('button', { name: 'Upload data · 2 of 5 in' })).toBeTruthy();
    await openPanel();
    expect(row('Pay register').getByText('✓ Cost centre allocation.xlsx')).toBeTruthy();
    expect(row('Timesheet').getByText('✓ Cost centre allocation.xlsx')).toBeTruthy();
    expect(row('MIS set-up workbook').getByText('Needed')).toBeTruthy();
    expect(row('MIS set-up workbook').queryByRole('button')).toBeNull();
  });

  it('the set-up row reads the workbook through the set-up import', async () => {
    stub({}, (url, init) =>
      url.endsWith('/setup/legacy') && init?.method === 'POST'
        ? new Response(
            JSON.stringify({
              serviceLines: 4,
              heads: 12,
              ledgers: 80,
              warnings: [],
            }),
            { status: 200 },
          )
        : undefined,
    );
    renderStrip();
    await pick('MIS set-up workbook file', [file('mis.xlsx')]);
    await waitFor(() => expect(toast.toastSuccess).toHaveBeenCalledWith('Set-up imported', '4 service lines, 12 report heads, 80 ledgers'));
    expect(((calls.find((c) => c.url.endsWith('/setup/legacy'))?.body as FormData).get('file') as File).name).toBe('mis.xlsx');
  });

  it('the trial balance row sends the file as accounts for the page month, CSV allowed, and the panel closes on the staged card', async () => {
    stub();
    renderStrip();
    await openPanel();
    const input = screen.getByLabelText(TB) as HTMLInputElement;
    expect([input.accept, input.multiple]).toEqual(['.xlsx,.xls,.csv,.zip', true]);
    fireEvent.change(input, { target: { files: [file('tb.xlsx')] } });
    expect(await screen.findByText('188 ledgers · 1-Apr-26 to 30-Apr-26')).toBeTruthy();
    expect([...sent(posted()), posted().get('source')]).toEqual(['tb.xlsx', null, 'accounts', '2026-04', null]);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    // One upload is one card, titled with what it is, and no Apply all row.
    expect(cards()).toEqual(['Trial balance']);
    expect(screen.queryByText(/files read/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Apply to Apr-26' }));
    await waitFor(() => expect(calls.some((c) => c.url === '/api/mis/uploads/up1/apply')).toBe(true));
    await waitFor(() => expect(cards()).toEqual([]));
    expect(toast.toastSuccess).toHaveBeenCalledWith('Applied to Apr-26');
  });

  it('the client revenue row sends its file, or one zip, as accounts', async () => {
    stub();
    renderStrip();
    await pick(SALES, [file('cost centres.zip')]);
    await waitFor(() => expect(posted()).toBeTruthy());
    expect(sent(posted())).toEqual(['cost centres.zip', null, 'accounts', '2026-04']);
  });

  it('the trial balance and the sales file picked together go up as file and file2', async () => {
    stub();
    renderStrip();
    await pick(TB, [file('tb.xlsx'), file('sales.csv')]);
    await waitFor(() => expect(posted()).toBeTruthy());
    expect(sent(posted())).toEqual(['tb.xlsx', 'sales.csv', 'accounts', '2026-04']);
  });

  it('refuses three files, and a zip beside another file, before sending', async () => {
    stub();
    renderStrip();
    await pick(
      TB,
      ['a', 'b', 'c'].map((n) => file(`${n}.xlsx`)),
    );
    expect(toast.toastError).toHaveBeenLastCalledWith('Too many files', 'Pick one zip, or the files themselves, up to two.');
    fireEvent.change(screen.getByLabelText(PAY), {
      target: { files: [file('entomo.zip'), file('pay register.xlsx')] },
    });
    expect(toast.toastError).toHaveBeenLastCalledWith('A zip goes up on its own', 'Pick one zip, or the files themselves, up to two.');
    await new Promise((r) => setTimeout(r, 20));
    expect(posted()).toBeUndefined();
  });

  it('files dropped on the panel go up as accounts, which the server sorts', async () => {
    stub();
    renderStrip();
    const dialog = await openPanel();
    fireEvent.drop(within(dialog).getByRole('group', { name: 'Files for the month' }), { dataTransfer: { files: [file('april.zip')] } });
    await waitFor(() => expect(posted()).toBeTruthy());
    expect(sent(posted())).toEqual(['april.zip', null, 'accounts', '2026-04']);
  });

  it('a Zoho Books trial balance is refused with a plain message', async () => {
    stub({}, (url, init) =>
      url.endsWith('/uploads') && init?.method === 'POST'
        ? new Response(JSON.stringify({ error: 'zoho_tb_not_supported' }), {
            status: 400,
          })
        : undefined,
    );
    renderStrip();
    await pick(TB, [file('zoho tb.xlsx')]);
    await waitFor(() => expect(toast.toastError).toHaveBeenCalledWith('The file could not be read', expect.stringMatching(/Zoho Books trial balance/)));
    // The panel stays open so another file can be picked.
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('Files this month lists the files, marking ones that came from Zoho', async () => {
    stub({}, (url) =>
      url.includes('/uploads?')
        ? new Response(
            JSON.stringify({
              uploads: [
                {
                  ...applied('z1', 'timesheet', 'Cost centre.xlsx', {
                    source: 'zoho',
                  }),
                  createdAt: '2026-12-01T02:00:00Z',
                  appliedAt: null,
                },
              ],
            }),
          )
        : undefined,
    );
    renderStrip();
    await openPanel();
    fireEvent.click(await screen.findByRole('button', { name: /Files this month \(1\)/ }));
    expect(await screen.findByText('Uploads for April 2026')).toBeTruthy();
    expect(screen.getByText('Cost centre.xlsx')).toBeTruthy();
    expect(screen.getByText('From Zoho')).toBeTruthy();
  });
});

describe('the pay register and the timesheet', () => {
  it('a pay register picked alone waits for the timesheet, and the two go up together once it comes', async () => {
    stub();
    renderStrip();
    await pick(PAY, [file('pay register.xlsx')]);
    expect(await screen.findByText('Chosen · waiting for the timesheet')).toBeTruthy();
    expect(row('Pay register').getByText('Waiting')).toBeTruthy();
    expect(row('Pay register').getByText('pay register.xlsx')).toBeTruthy();
    expect(row('Pay register').getByRole('button', { name: 'Change: Pay register' })).toBeTruthy();
    expect(row('Timesheet').getByText('Now upload the timesheet')).toBeTruthy();
    expect(row('Timesheet').getByText('Needed')).toBeTruthy();
    await new Promise((r) => setTimeout(r, 20));
    expect(posted()).toBeUndefined();
    // Closing the panel keeps the chosen file.
    fireEvent.click(screen.getAllByRole('button', { name: 'Close' })[1]);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await pick(TIMESHEET, [file('timesheet comprehensive.xlsx')]);
    await waitFor(() => expect(posted()).toBeTruthy());
    expect(posts()).toHaveLength(1);
    expect(sent(posted())).toEqual(['pay register.xlsx', 'timesheet comprehensive.xlsx', 'timesheet', '2026-04']);
  });

  it('a timesheet picked first waits for the pay register, and the pay register still goes first', async () => {
    stub();
    renderStrip();
    await pick(TIMESHEET, [file('timesheet.xlsx')]);
    expect(await screen.findByText('Chosen · waiting for the pay register')).toBeTruthy();
    expect(row('Pay register').getByText('Now upload the pay register')).toBeTruthy();
    fireEvent.change(screen.getByLabelText(PAY), {
      target: { files: [file('pay.xlsx')] },
    });
    await waitFor(() => expect(posted()).toBeTruthy());
    expect(sent(posted())).toEqual(['pay.xlsx', 'timesheet.xlsx', 'timesheet', '2026-04']);
  });

  it('picking a second pay register replaces the one waiting', async () => {
    stub();
    renderStrip();
    await pick(PAY, [file('old pay.xlsx')]);
    fireEvent.change(await screen.findByLabelText(PAY), {
      target: { files: [file('new pay.xlsx')] },
    });
    expect(await row('Pay register').findByText('new pay.xlsx')).toBeTruthy();
    fireEvent.change(screen.getByLabelText(TIMESHEET), {
      target: { files: [file('ts.xlsx')] },
    });
    await waitFor(() => expect(posted()).toBeTruthy());
    expect(sent(posted())).toEqual(['new pay.xlsx', 'ts.xlsx', 'timesheet', '2026-04']);
  });

  it('both files picked at once from either row go up together, as picked', async () => {
    stub();
    renderStrip();
    await pick(TIMESHEET, [file('pay register.xlsx'), file('timesheet comprehensive.xlsx')]);
    await waitFor(() => expect(posted()).toBeTruthy());
    expect(sent(posted())).toEqual(['pay register.xlsx', 'timesheet comprehensive.xlsx', 'timesheet', '2026-04']);
  });

  it('a zip from the pay register row goes straight up as the timesheet import', async () => {
    stub();
    renderStrip();
    await pick(PAY, [file('entomo.ZIP')]);
    await waitFor(() => expect(posted()).toBeTruthy());
    expect(sent(posted())).toEqual(['entomo.ZIP', null, 'timesheet', '2026-04']);
  });

  it('a file waiting can be read on its own (the older single sheet) or cleared', async () => {
    stub();
    renderStrip();
    await pick(TIMESHEET, [file('allocation.xlsx')]);
    fireEvent.click(await screen.findByRole('button', { name: 'Clear' }));
    expect(screen.queryByText(/Chosen · waiting/)).toBeNull();
    fireEvent.change(screen.getByLabelText(TIMESHEET), {
      target: { files: [file('allocation.xlsx')] },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Read it on its own' }));
    await waitFor(() => expect(posted()).toBeTruthy());
    expect(sent(posted())).toEqual(['allocation.xlsx', null, 'timesheet', '2026-04']);
  });

  it('a pair for another month names the month on screen', async () => {
    stub({}, (url, init) =>
      url.endsWith('/uploads') && init?.method === 'POST'
        ? new Response(JSON.stringify({ error: 'no_hours_in_month' }), {
            status: 400,
          })
        : undefined,
    );
    renderStrip();
    await pick(PAY, [file('pay.xlsx'), file('ts.xlsx')]);
    await waitFor(() => expect(toast.toastError).toHaveBeenCalledWith('The files could not be read', expect.stringMatching(/Neither file has figures for Apr-26/)));
  });

  it('the staged timesheet warns when hours still in draft in entomo were counted', async () => {
    const staged = {
      ...TIMESHEET_STAGED,
      upload: {
        ...TIMESHEET_STAGED.upload,
        id: 'up2',
        stats: {
          ...TIMESHEET_STAGED.upload.stats,
          draft: { entries: 14, hours: 112 },
        },
      },
      month: '2026-04',
    };
    stub({}, answering(staged));
    renderStrip();
    await pick(PAY, [file('pay register.xlsx'), file('timesheet.xlsx')]);
    expect(await screen.findByText('14 timesheet entries (112 hours) were still in draft in entomo and were counted.')).toBeTruthy();
    expect(screen.getByText('63 employees · 9 client columns · pay register.xlsx + timesheet.xlsx')).toBeTruthy();
  });
});

describe('Sync from Zoho', () => {
  const zoho = (state: object) => (url: string, init?: RequestInit) =>
    url.endsWith('/zoho') && (init?.method ?? 'GET') === 'GET' ? new Response(JSON.stringify({ ...NO_ZOHO, ...state })) : undefined;

  it('says how to connect Zoho while it is not connected, and calls nothing', async () => {
    stub({}, zoho({ configured: true, connected: false }));
    renderStrip();
    await openPanel();
    fireEvent.click(
      await row('Client revenue').findByRole('button', {
        name: 'Sync from Zoho',
      }),
    );
    expect(row('Client revenue').getByText('Zoho is not connected yet. A firm admin connects it once in Firm settings > Integrations.')).toBeTruthy();
    expect(calls.some((c) => c.url.includes('zoho-sync'))).toBe(false);
  });

  it('asks for the Zoho Books organisation, saves it, then syncs the client revenue and hands the staged upload on', async () => {
    let orgId: string | null = null;
    const orgs = [
      { id: 'o1', name: 'Org One' },
      { id: 'o2', name: 'Org Two' },
    ];
    stub({}, (url, init) => {
      const state = () =>
        new Response(
          JSON.stringify({
            configured: true,
            connected: true,
            orgId,
            orgName: orgs.find((o) => o.id === orgId)?.name ?? null,
            orgs,
            canChoose: true,
          }),
        );
      if (url.endsWith('/zoho') && init?.method === 'PUT') {
        orgId = JSON.parse(String(init.body)).orgId;
        return state();
      }
      if (url.endsWith('/zoho')) return state();
      if (url.endsWith('/zoho-sync')) return new Response(JSON.stringify(SALES_STAGED), { status: 201 });
      return undefined;
    });
    renderStrip();
    await openPanel();
    const sync = await row('Client revenue').findByRole('button', {
      name: 'Sync from Zoho',
    });
    await waitFor(() => expect((sync as HTMLButtonElement).disabled).toBe(true));
    fireEvent.change(row('Client revenue').getByLabelText('Zoho Books organisation'), { target: { value: 'o2' } });
    expect(await row('Client revenue').findByText('Org Two')).toBeTruthy();
    expect(row('Client revenue').getByRole('button', { name: 'Change' })).toBeTruthy();
    expect(calls.find((c) => c.method === 'PUT')).toMatchObject({
      url: '/api/mis/books/b1/zoho',
      body: JSON.stringify({ orgId: 'o2' }),
    });
    fireEvent.click(row('Client revenue').getByRole('button', { name: 'Sync from Zoho' }));
    await waitFor(() => expect(cards()).toEqual(['Client sales']));
    expect(calls.find((c) => c.url.endsWith('/zoho-sync'))).toMatchObject({
      url: '/api/mis/books/b1/months/2026-04/zoho-sync',
      method: 'POST',
      body: JSON.stringify({ what: 'sales' }),
    });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('someone who may not choose the organisation is told the manager chooses it', async () => {
    stub(
      {},
      zoho({
        configured: true,
        connected: true,
        orgs: [{ id: 'o1', name: 'Org One' }],
        canChoose: false,
      }),
    );
    renderStrip();
    await openPanel();
    expect(await row('Client revenue').findByText('The MIS manager chooses the Zoho Books organisation first.')).toBeTruthy();
    expect(row('Client revenue').queryByLabelText('Zoho Books organisation')).toBeNull();
  });

  it('a failed sync names the reason', async () => {
    stub({}, (url, init) =>
      url.endsWith('/zoho-sync')
        ? new Response(JSON.stringify({ error: 'zoho_read_failed' }), {
            status: 502,
          })
        : zoho({
            configured: true,
            connected: true,
            orgId: 'o1',
            orgName: 'Org One',
            canChoose: true,
          })(url, init),
    );
    renderStrip();
    await openPanel();
    expect(await row('Client revenue').findByText('Org One')).toBeTruthy();
    fireEvent.click(row('Client revenue').getByRole('button', { name: 'Sync from Zoho' }));
    await waitFor(() => expect(toast.toastError).toHaveBeenCalledWith('Could not sync from Zoho', misErrorText('zoho_read_failed')));
  });

  it("the trial balance row's Sync from Zoho only explains that the trial balance must be exported", async () => {
    stub(
      {},
      zoho({
        configured: true,
        connected: true,
        orgId: 'o1',
        orgName: 'Org One',
        canChoose: true,
      }),
    );
    renderStrip();
    await openPanel();
    fireEvent.click(row('Trial balance').getByRole('button', { name: 'Sync from Zoho' }));
    expect(row('Trial balance').getByText(misErrorText('zoho_tb_not_available'))).toBeTruthy();
    expect(calls.some((c) => c.url.includes('zoho-sync'))).toBe(false);
  });
});

describe('the cards an import raises', () => {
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
    await pick(TB, [file('april.zip')]);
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
    await pick(TB, [file('tb.xlsx'), file('sales.xlsx')]);
    await waitFor(() => expect(cards()).toEqual(['Trial balance', 'Client sales']));
    expect(toast.toastInfo).not.toHaveBeenCalled();
    skipped = [{ fileName: 'zoho tb.xlsx', error: 'zoho_tb_not_supported' }];
    await pick(PAY, [file('april.zip')]);
    await waitFor(() => expect(toast.toastInfo).toHaveBeenCalledWith('1 file in the zip was left out', expect.stringMatching(/^zoho tb\.xlsx: This looks like a Zoho Books trial balance/)));
  });

  it('Apply all applies every staged upload in order and clears the list', async () => {
    stub({}, answering({ ...TB_STAGED, others: [SALES_STAGED, TIMESHEET_STAGED] }));
    renderStrip();
    await pick(TB, [file('april.zip')]);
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
    await pick(TB, [file('april.zip')]);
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
    await pick(TB, [file('april.zip')]);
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
    await pick(TB, [file('april.zip')]);
    await waitFor(() => expect(cards()).toHaveLength(3));
    fireEvent.click(screen.getAllByRole('button', { name: 'Discard' })[1]);
    await waitFor(() => expect(cards()).toEqual(['Trial balance', 'Salaries and hours']));
    await waitFor(() =>
      expect(
        (
          screen.getByRole('button', {
            name: 'Discard all',
          }) as HTMLButtonElement
        ).disabled,
      ).toBe(false),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Discard all' }));
    await waitFor(() => expect(cards()).toEqual([]));
    expect(settled()).toEqual(['DELETE /api/mis/uploads/up2', 'DELETE /api/mis/uploads/up1', 'DELETE /api/mis/uploads/up3']);
    expect(toast.toastSuccess).not.toHaveBeenCalled();
  });

  it('a file for another month offers to open that month', async () => {
    stub({}, answering({ ...TB_STAGED, month: '2026-05' }));
    renderStrip();
    await pick(TB, [file('tb.xlsx')]);
    expect(await screen.findByText(/This file is for May-26\./)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Open May-26' }));
    expect(onOpenMonth).toHaveBeenCalledWith('2026-05');
  });

  it('shows a card for each kind of new thing in the applied files', async () => {
    stub({
      snapshot: {
        checks: [],
        statement: {
          unmapped: [{ ledger: 'Stray Ledger', monthAmount: 5, closingSigned: 0 }],
        },
      },
      unmatched: [
        {
          sourceRow: 3,
          rawCode: null,
          rawName: 'New Person',
          gross: 50000,
          timesheetHours: 152,
          hours: {},
        },
      ],
      newColumns: ['Client Z'],
    });
    renderStrip();
    expect(await screen.findByText('New ledgers to map')).toBeTruthy();
    expect(screen.getByText('Stray Ledger')).toBeTruthy();
    expect(screen.getByText('New employee found')).toBeTruthy();
    expect(screen.getByText('New Person')).toBeTruthy();
    expect(screen.getByText('New client columns')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Report head for Stray Ledger'), {
      target: { value: 'h1' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save 1 mappings/ }));
    await waitFor(() => expect(calls.find((c) => c.url.includes('/ledger-map'))?.body).toBe(JSON.stringify({ entries: [{ ledger: 'Stray Ledger', headId: 'h1' }] })));
  });

  it('offers the set-up import to the manager while the book has no report heads', async () => {
    stub({}, (url) =>
      url.includes('/setup')
        ? new Response(
            JSON.stringify({
              serviceLines: [],
              reportHeads: [],
              ledgerMap: {},
              columns: [],
            }),
          )
        : undefined,
    );
    renderStrip();
    expect(await screen.findByText("Set up from the client's existing MIS workbook")).toBeTruthy();
  });
});
