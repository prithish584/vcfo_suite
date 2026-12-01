import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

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
  { employeeId: 'e1', name: 'Asha Rao', serviceLineId: 'ta', gross: 120000, timesheetHours: 160, bookedHours: 160, costPerHour: 750, cost: { 'Client A': 60000, 'Acme-Internal': 60000 }, unallocated: 0, flags: [] },
  { employeeId: 'e2', name: 'Ravi Kumar', serviceLineId: 'ta', gross: 50000, timesheetHours: 140, bookedHours: 0, costPerHour: 357.14, cost: {}, unallocated: 50000, flags: ['hours_mismatch'] },
];

function stub(withSplits: boolean) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const ok = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });
      if (url.includes('/setup')) return ok({ serviceLines: [{ id: 'ta', code: 'TA', name: 'Talent Acquisition', kind: 'line', sort: 0 }], reportHeads: [], ledgerMap: {}, columns: [] });
      return ok({ manages: withSplits, splits: withSplits ? splits : null, snapshot: { salary, checks: [] } });
    }),
  );
}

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
});
