import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('@/lib/toast-errors', () => ({ toastError: vi.fn(), toastSuccess: vi.fn() }));
const { EmployeesTab } = await import('./EmployeesTab');

const LINES = [
  { id: 'ta', code: 'TA', name: 'Talent Acquisition', kind: 'line', sort: 0 },
  { id: 'bss', code: 'BSS', name: 'BSS', kind: 'line', sort: 1 },
];
const PEOPLE = [
  { id: 'e1', code: '001', name: 'Asha Rao', department: 'HR', category: 'TA', serviceLineId: 'ta', subLine: null, active: true, leftMonth: null, aliases: ['a rao'] },
  { id: 'e2', code: '002', name: 'Ravi Kumar', department: 'Sales', category: 'Client management', serviceLineId: null, subLine: null, active: true, leftMonth: null, aliases: [] },
  { id: 'e3', code: '009', name: 'Old Timer', department: 'HR', category: 'TA', serviceLineId: 'ta', subLine: null, active: false, leftMonth: '2026-03-01', aliases: [] },
  { id: 'e4', code: '010', name: 'Neha Shah', department: 'Ops', category: 'Unknown', serviceLineId: null, subLine: null, active: false, leftMonth: '2026-02-01', aliases: [] },
  { id: 'e5', code: '011', name: 'Kiran Das', department: 'Ops', category: 'bss - Payroll', serviceLineId: null, subLine: 'Payroll', active: true, leftMonth: null, aliases: [] },
];
const JOINERS = [
  { id: 'e6', code: '012', name: 'New Joiner', department: 'Sales', category: 'Client management', serviceLineId: null, subLine: null, active: true, leftMonth: null, aliases: [] },
  { id: 'e7', code: '013', name: 'Second Joiner', department: 'HR', category: 'Talent Acquisition', serviceLineId: null, subLine: null, active: true, leftMonth: null, aliases: [] },
];
const calls: Array<{ url: string; method: string; body: unknown }> = [];

function stub(manages = true, opts: { joiners?: boolean } = {}) {
  calls.length = 0;
  let imported = false;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      const sent = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
      calls.push({ url, method, body: sent });
      const ok = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });
      if (url.includes('/setup') && method === 'PUT') {
        const codes = (sent.serviceLines as Array<{ code: string }>).map((l) => l.code.toLowerCase());
        if (new Set(codes).size !== codes.length) return new Response(JSON.stringify({ error: 'duplicate_service_line' }), { status: 400 });
        return ok({ serviceLines: sent.serviceLines });
      }
      if (url.includes('/setup')) return ok({ serviceLines: LINES, reportHeads: [], ledgerMap: {}, columns: [] });
      if (url.endsWith('/employees')) return ok({ employees: imported && opts.joiners ? [...PEOPLE, ...JOINERS] : PEOPLE });
      if (url.endsWith('/employees/import')) {
        imported = true;
        return ok({ created: 1, updated: 40, left: 2, leftNames: ['Gone One', 'Gone Two'], rejoined: 1, unassignedCategories: [] });
      }
      if (url.startsWith('/api/mis/employees/')) return ok({ ok: true });
      return ok({ manages, snapshot: { checks: [] } });
    }),
  );
}

function renderTab() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <EmployeesTab bookId="b1" month="2026-06" />
    </QueryClientProvider>,
  );
}

/** Text in the master table, leaving out the "Service line needed" card and select options. */
const inMaster = (text: string) => screen.queryAllByText(text).filter((el) => el.tagName !== 'OPTION' && !el.closest('ul[aria-label="People who need a service line"]'));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('EmployeesTab', () => {
  it('lists the master with each person’s line, or their category while no line is set', async () => {
    stub();
    renderTab();
    expect((await screen.findAllByText('Asha Rao')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Client management').length).toBeGreaterThan(0);
    // A line shows by its full name, or by its code while it has none.
    expect(inMaster('Talent Acquisition').length).toBeGreaterThan(0);
  });

  it('finds a person by an alias and filters people with no line', async () => {
    stub();
    renderTab();
    await screen.findAllByText('Asha Rao');
    fireEvent.change(screen.getByLabelText('Search employees'), { target: { value: 'a rao' } });
    expect(inMaster('Ravi Kumar')).toHaveLength(0);
    fireEvent.change(screen.getByLabelText('Search employees'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Service line'), { target: { value: 'none' } });
    expect(screen.queryAllByText('Asha Rao')).toHaveLength(0);
    expect(inMaster('Ravi Kumar').length).toBeGreaterThan(0);
  });

  it('a line move asks from which month and sends it', async () => {
    stub();
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Asha Rao' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Service line'), { target: { value: 'bss' } });
    expect(within(dialog).getByLabelText('The change applies from')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.find((c) => c.url === '/api/mis/employees/e1')?.body).toMatchObject({ action: 'update', serviceLineId: 'bss', fromMonth: '2026-06' }));
  });

  it('only the manager sees the sheet import', async () => {
    stub(false);
    renderTab();
    await screen.findAllByText('Asha Rao');
    expect(screen.queryByRole('button', { name: /Import/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Service lines/ })).toBeNull();
  });

  it('keeps people who left in their own group, shown only on request', async () => {
    stub();
    renderTab();
    await screen.findAllByText('Asha Rao');
    expect(screen.queryAllByText('Old Timer')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Show people who left (2)' }));
    const group = screen.getByRole('region', { name: 'People who left' });
    expect(within(group).getAllByText('Old Timer').length).toBeGreaterThan(0);
    expect(within(group).getAllByText('Left Mar-26').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Hide people who left (2)' }));
    expect(screen.queryAllByText('Old Timer')).toHaveLength(0);
  });

  it('imports the sheet for the month on screen and says who was added, updated, marked as left or back', async () => {
    const { toastSuccess } = await import('@/lib/toast-errors');
    stub();
    renderTab();
    await screen.findAllByText('Asha Rao');
    fireEvent.change(screen.getByLabelText('Choose the Sevice Line Alloc workbook'), { target: { files: [new File(['x'], 'alloc.xlsx')] } });
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('1 added, 40 updated, 2 marked as left, 1 back again', 'Not in the sheet, so marked as left from Jun-26: Gone One, Gone Two'));
  });

  it('asks for a line for every active person who has none, and only them', async () => {
    stub();
    renderTab();
    const card = await screen.findByRole('list', { name: 'People who need a service line' });
    expect(within(card).getByText('Ravi Kumar')).toBeTruthy();
    expect(within(card).getByText('Kiran Das')).toBeTruthy();
    expect(within(card).queryByText('Asha Rao')).toBeNull();
    expect(within(card).queryByText('Neha Shah')).toBeNull();
    expect(within(card).queryByText('Old Timer')).toBeNull();
    expect(within(card).getByText(/Sheet says “Client management”/)).toBeTruthy();
  });

  it('preselects the line the sheet category names', async () => {
    stub();
    renderTab();
    await screen.findByRole('list', { name: 'People who need a service line' });
    expect((screen.getByLabelText('Service line for Kiran Das') as HTMLSelectElement).value).toBe('bss');
    expect((screen.getByLabelText('Service line for Ravi Kumar') as HTMLSelectElement).value).toBe('');
    expect((screen.getByLabelText('Sub-line for Kiran Das') as HTMLInputElement).value).toBe('Payroll');
  });

  it('Save all sends one update per row with a line, from the month on screen', async () => {
    stub();
    renderTab();
    await screen.findByRole('list', { name: 'People who need a service line' });
    fireEvent.change(screen.getByLabelText('Service line for Ravi Kumar'), { target: { value: 'ta' } });
    fireEvent.change(screen.getByLabelText('Sub-line for Ravi Kumar'), { target: { value: 'Recruiting' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save all' }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'PATCH')).toHaveLength(2));
    const patches = calls.filter((c) => c.method === 'PATCH');
    expect(patches.find((c) => c.url === '/api/mis/employees/e2')?.body).toEqual({ action: 'update', serviceLineId: 'ta', subLine: 'Recruiting', fromMonth: '2026-06' });
    expect(patches.find((c) => c.url === '/api/mis/employees/e5')?.body).toEqual({ action: 'update', serviceLineId: 'bss', subLine: 'Payroll', fromMonth: '2026-06' });
  });

  it('Save all leaves out rows still without a line', async () => {
    stub();
    renderTab();
    await screen.findByRole('list', { name: 'People who need a service line' });
    fireEvent.click(screen.getByRole('button', { name: 'Save all' }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'PATCH')).toHaveLength(1));
    expect(calls.find((c) => c.method === 'PATCH')?.url).toBe('/api/mis/employees/e5');
  });

  it('after an import, says how many new people need a service line and asks for them', async () => {
    const { toastSuccess } = await import('@/lib/toast-errors');
    stub(true, { joiners: true });
    renderTab();
    await screen.findAllByText('Asha Rao');
    fireEvent.change(screen.getByLabelText('Choose the Sevice Line Alloc workbook'), { target: { files: [new File(['x'], 'alloc.xlsx')] } });
    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith('1 added, 40 updated, 2 marked as left, 1 back again', expect.stringContaining('2 new people need a service line')));
    const card = screen.getByRole('list', { name: 'People who need a service line' });
    expect(within(card).getByText('New Joiner')).toBeTruthy();
    // "Talent Acquisition" is the full name of TA, so it is preselected.
    expect((screen.getByLabelText('Service line for Second Joiner') as HTMLSelectElement).value).toBe('ta');
  });

  it('the Service lines dialog renames a line and adds one', async () => {
    stub();
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: /Service lines/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Full name of BSS'), { target: { value: 'Business Support Services' } });
    fireEvent.click(within(dialog).getByRole('button', { name: /Add a line/ }));
    fireEvent.change(within(dialog).getByLabelText('Code of new line 1'), { target: { value: 'ADV' } });
    fireEvent.change(within(dialog).getByLabelText('Full name of new line 1'), { target: { value: 'Advisory' } });
    fireEvent.change(within(dialog).getByLabelText('Kind of new line 1'), { target: { value: 'overhead_pool' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === 'PUT')?.body).toEqual({
        serviceLines: [
          { code: 'TA', name: 'Talent Acquisition', kind: 'line', sort: 0, active: true },
          { code: 'BSS', name: 'Business Support Services', kind: 'line', sort: 1, active: true },
          { code: 'ADV', name: 'Advisory', kind: 'overhead_pool', sort: 2, active: true },
        ],
      }),
    );
    expect(calls.find((c) => c.method === 'PUT')?.url).toBe('/api/mis/books/b1/setup');
  });

  it("Use Summit's four lines renames the matching lines and adds Real Estate and Consulting", async () => {
    stub();
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: /Service lines/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: "Use Summit's four lines" }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'PUT')).toBeTruthy());
    const sent = (calls.find((c) => c.method === 'PUT')!.body as { serviceLines: Array<{ code: string; name: string; active: boolean }> }).serviceLines;
    expect(sent.filter((l) => l.active).map((l) => l.name).slice(0, 4)).toEqual(['Business Support Services', 'Talent Acquisition', 'Real Estate', 'Consulting']);
  });

  it('the Service lines dialog shows why a duplicate code is refused', async () => {
    stub();
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: /Service lines/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: /Add a line/ }));
    fireEvent.change(within(dialog).getByLabelText('Code of new line 1'), { target: { value: 'ta' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect((await within(dialog).findByRole('alert')).textContent).toBe('Two lines have the same code. Give each line its own code.');
    expect(screen.getByRole('dialog')).toBeTruthy();
  });
});
