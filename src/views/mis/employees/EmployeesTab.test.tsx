import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('@/lib/toast-errors', () => ({ toastError: vi.fn(), toastSuccess: vi.fn() }));
const { EmployeesTab } = await import('./EmployeesTab');

const LINES = [
  { id: 'ta', code: 'TA', name: 'TA', kind: 'line', sort: 0 },
  { id: 'bss', code: 'BSS', name: 'BSS', kind: 'line', sort: 1 },
];
const PEOPLE = [
  { id: 'e1', code: '001', name: 'Asha Rao', department: 'HR', category: 'TA', serviceLineId: 'ta', subLine: null, active: true, leftMonth: null, aliases: ['a rao'] },
  { id: 'e2', code: '002', name: 'Ravi Kumar', department: 'Sales', category: 'Client management', serviceLineId: null, subLine: null, active: true, leftMonth: null, aliases: [] },
  { id: 'e3', code: '009', name: 'Old Timer', department: 'HR', category: 'TA', serviceLineId: 'ta', subLine: null, active: false, leftMonth: '2026-03-01', aliases: [] },
];
const calls: Array<{ url: string; method: string; body: unknown }> = [];

function stub(manages = true) {
  calls.length = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, method: init?.method ?? 'GET', body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined });
      const ok = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });
      if (url.includes('/setup')) return ok({ serviceLines: LINES, reportHeads: [], ledgerMap: {}, columns: [] });
      if (url.endsWith('/employees')) return ok({ employees: PEOPLE });
      if (url.endsWith('/employees/import')) return ok({ created: 1, updated: 40, left: 2, leftNames: ['Gone One', 'Gone Two'], rejoined: 1, unassignedCategories: [] });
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

afterEach(() => vi.unstubAllGlobals());

describe('EmployeesTab', () => {
  it('lists the master with each person’s line, or their category while no line is set', async () => {
    stub();
    renderTab();
    expect((await screen.findAllByText('Asha Rao')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Client management').length).toBeGreaterThan(0);
  });

  it('finds a person by an alias and filters people with no line', async () => {
    stub();
    renderTab();
    await screen.findAllByText('Asha Rao');
    fireEvent.change(screen.getByLabelText('Search employees'), { target: { value: 'a rao' } });
    expect(screen.queryAllByText('Ravi Kumar')).toHaveLength(0);
    fireEvent.change(screen.getByLabelText('Search employees'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Service line'), { target: { value: 'none' } });
    expect(screen.queryAllByText('Asha Rao')).toHaveLength(0);
    expect(screen.getAllByText('Ravi Kumar').length).toBeGreaterThan(0);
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
  });

  it('keeps people who left in their own group, shown only on request', async () => {
    stub();
    renderTab();
    await screen.findAllByText('Asha Rao');
    expect(screen.queryAllByText('Old Timer')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Show people who left (1)' }));
    const group = screen.getByRole('region', { name: 'People who left' });
    expect(within(group).getAllByText('Old Timer').length).toBeGreaterThan(0);
    expect(within(group).getAllByText('Left Mar-26').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Hide people who left (1)' }));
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
});
