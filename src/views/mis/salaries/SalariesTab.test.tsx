import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const toast = vi.hoisted(() => ({ toastError: vi.fn(), toastSuccess: vi.fn() }));
vi.mock('@/lib/toast-errors', () => toast);
const { SalariesTab } = await import('./SalariesTab');

const salary = {
  employees: 2,
  gross: 170000,
  hours: 300,
  billableHours: 250,
  unallocated: 50000,
  customers: [
    { customer: 'Client A', kind: 'customer', hours: 150, cost: 80000, byLine: {} },
    { customer: 'Acme-Internal', kind: 'internal', hours: 50, cost: 20000, byLine: {} },
  ],
  byLine: {},
};
const splits = [
  {
    rowId: 'r1',
    kind: 'fte',
    edited: false,
    employeeId: 'e1',
    name: 'Asha Rao',
    serviceLineId: 'ta',
    gross: 120000,
    timesheetHours: 160,
    bookedHours: 160,
    costPerHour: 750,
    cost: { 'Client A': 60000, 'Acme-Internal': 60000 },
    unallocated: 0,
    flags: [],
  },
  {
    rowId: 'r2',
    kind: 'consultant',
    edited: true,
    employeeId: 'e2',
    name: 'Ravi Kumar',
    serviceLineId: 'ta',
    gross: 50000,
    timesheetHours: 140,
    bookedHours: 0,
    costPerHour: 357.14,
    cost: {},
    unallocated: 50000,
    flags: ['hours_mismatch'],
  },
];

const calls: Array<{ url: string; method: string; body: unknown }> = [];

function stub(withSplits: boolean, over: object = {}) {
  calls.length = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, method: init?.method ?? 'GET', body: init?.body });
      const ok = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });
      if (url.includes('/timesheet-rows/')) return ok({ ok: true });
      if (url.includes('/setup')) return ok({ serviceLines: [{ id: 'ta', code: 'TA', name: 'Talent Acquisition', kind: 'line', sort: 0 }], reportHeads: [], ledgerMap: {}, columns: [] });
      return ok({ manages: withSplits, splits: withSplits ? splits : null, uploads: { tb: null, timesheet: null }, snapshot: { salary, checks: [] }, ...over });
    }),
  );
}

const patched = () => calls.find((c) => c.method === 'PATCH');

function renderTab() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <SalariesTab bookId="b1" month="2026-04" />
    </QueryClientProvider>,
  );
}

afterEach(() => vi.unstubAllGlobals());

describe('SalariesTab', () => {
  it('shows one row per person and one column per client, in cost or hours', async () => {
    stub(true);
    renderTab();
    expect(await screen.findByText('Asha Rao')).toBeTruthy();
    expect(screen.getByRole('columnheader', { name: 'Client A' })).toBeTruthy();
    expect(screen.getAllByText('₹60,000').length).toBe(2);
    fireEvent.click(screen.getByRole('tab', { name: 'Hours' }));
    expect(screen.getAllByText('80').length).toBe(2);
  });

  it('lists the flags in words with the amount left off any client', async () => {
    stub(true);
    renderTab();
    expect(await screen.findByText(/client hours do not add up/)).toBeTruthy();
    expect(screen.getByText(/₹50,000 goes to "not on a client"/)).toBeTruthy();
  });

  it('someone who does not manage the book sees totals by customer only', async () => {
    stub(false);
    renderTab();
    expect(await screen.findByText('Totals only')).toBeTruthy();
    expect(screen.queryByText('Asha Rao')).toBeNull();
    expect(screen.getByText('Client A')).toBeTruthy();
  });

  it('shows each person’s line by its full name', async () => {
    stub(true);
    renderTab();
    expect(await screen.findByText('Asha Rao')).toBeTruthy();
    expect(screen.getAllByText('Talent Acquisition')).toHaveLength(2);
    expect(screen.queryByText('TA')).toBeNull();
  });

  it('says who is an FTE and who is a consultant, counts them, and marks an edited row', async () => {
    stub(true);
    renderTab();
    expect(await screen.findByText(/2 people \(1 FTE · 1 consultant\)/)).toBeTruthy();
    expect(
      screen
        .getAllByRole('columnheader')
        .map((h) => h.textContent)
        .slice(0, 3),
    ).toEqual(['Employee', 'Type', 'Line']);
    const row = (name: string) => screen.getAllByText(name)[0].closest('tr')!;
    expect(within(row('Asha Rao')).getByText('FTE')).toBeTruthy();
    expect(within(row('Asha Rao')).queryByText('Edited')).toBeNull();
    expect(within(row('Ravi Kumar')).getByText('Consultant')).toBeTruthy();
    expect(within(row('Ravi Kumar')).getByText('Edited')).toBeTruthy();
  });

  it('warns when hours still in draft in entomo were counted', async () => {
    stub(true, {
      uploads: {
        tb: null,
        timesheet: { id: 't1', kind: 'timesheet', fileName: 'pay.xlsx', sheetName: null, status: 'applied', stats: { rows: 2, draft: { entries: 12, hours: 96.5 } }, createdAt: '', appliedAt: '' },
      },
    });
    renderTab();
    expect(await screen.findByText('12 timesheet entries (96.5 hours) were still in draft in entomo and were counted.')).toBeTruthy();
  });

  it('the edit dialog shows the hours per client, totals them live, and saves only what changed', async () => {
    stub(true);
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Asha Rao' }));
    const dialog = await screen.findByRole('dialog');
    const hoursOn = (client: string) => within(dialog).getByLabelText(`Hours on ${client}`) as HTMLInputElement;
    expect([hoursOn('Client A').value, hoursOn('Acme-Internal').value]).toEqual(['80', '80']);
    expect(within(dialog).getByTestId('edit-total-hours').textContent).toBe('160');
    expect((within(dialog).getByRole('button', { name: 'Save' }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(within(dialog).getByLabelText('Type'), { target: { value: 'consultant' } });
    fireEvent.change(within(dialog).getByLabelText('Gross pay (₹)'), { target: { value: '130000' } });
    fireEvent.change(hoursOn('Client A'), { target: { value: '100' } });
    fireEvent.change(hoursOn('Acme-Internal'), { target: { value: '' } });
    expect(within(dialog).getByTestId('edit-total-hours').textContent).toBe('100');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(patched()).toBeTruthy());
    expect(patched()!.url).toBe('/api/mis/timesheet-rows/r1');
    expect(JSON.parse(patched()!.body as string)).toEqual({ kind: 'consultant', gross: 130000, hours: { 'Client A': 100, 'Acme-Internal': 0 } });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(toast.toastSuccess).toHaveBeenCalled();
  });

  it('a change of the gross alone leaves the hours out of the request', async () => {
    stub(true);
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Ravi Kumar' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Gross pay (₹)'), { target: { value: '55000' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(patched()).toBeTruthy());
    expect(JSON.parse(patched()!.body as string)).toEqual({ gross: 55000 });
  });

  it('a person with no cost per hour shows the booked total and a note instead of made-up hours', async () => {
    const unpaid = { ...splits[0], rowId: 'r3', name: 'Meera Nair', gross: 0, costPerHour: null, bookedHours: 40, timesheetHours: 40, cost: {}, flags: ['unpaid_hours'] };
    stub(true, { splits: [splits[0], unpaid] });
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Meera Nair' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/has 40 hours booked, but hours per client cannot be shown/)).toBeTruthy();
    expect(within(dialog).getByTestId('edit-total-hours').textContent).toBe('40');
    fireEvent.change(within(dialog).getByLabelText('Hours on Client A'), { target: { value: '25' } });
    expect(within(dialog).getByTestId('edit-total-hours').textContent).toBe('25');
  });

  it('a failed save keeps the dialog open and says why', async () => {
    stub(true);
    (fetch as unknown as ReturnType<typeof vi.fn>).mockImplementationOnce(
      async () => new Response(JSON.stringify({ manages: true, splits, uploads: { tb: null, timesheet: null }, snapshot: { salary, checks: [] } })),
    );
    renderTab();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Asha Rao' }));
    const dialog = await screen.findByRole('dialog');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ error: 'manager_only' }), { status: 403 })),
    );
    fireEvent.change(within(dialog).getByLabelText('Gross pay (₹)'), { target: { value: '1' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(toast.toastError).toHaveBeenCalledWith('Could not save the change', expect.stringMatching(/Only the MIS's manager/)));
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('there is no Edit for a row that is not stored, nor for someone who does not manage the book', async () => {
    stub(true, { splits: [{ ...splits[0], rowId: null }, splits[1]] });
    const first = renderTab();
    expect(await screen.findByRole('button', { name: 'Edit Ravi Kumar' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Edit Asha Rao' })).toBeNull();
    first.unmount();
    stub(false, { splits });
    renderTab();
    expect(await screen.findByText('Asha Rao')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Edit / })).toBeNull();
  });
});
