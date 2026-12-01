import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { MisSnapshot } from '@/lib/mis/model';
import { DashboardTab, DashboardView } from './DashboardTab';

/** The dashboard from one snapshot (sample figures), and the tab around it. */

const snapshot = {
  orgName: 'Acme',
  month: '2026-04',
  periodText: '1-Apr-26 to 30-Apr-26',
  currency: 'INR',
  serviceLines: [
    { id: 'ta', code: 'TA', name: 'TA', kind: 'line', sort: 0 },
    { id: 'ws', code: 'Workspace', name: 'Workspace', kind: 'line', sort: 1 },
  ],
  statement: {
    revenue: 1000000,
    direct: 600000,
    grossContribution: 400000,
    directOverheads: 50000,
    corporateOverheads: 100000,
    unallocatedOverheads: 100000,
    ebitda: 250000,
    ebitdaPct: 0.25,
    otherIncome: 0,
    depreciation: 10000,
    interest: 5000,
    pbt: 235000,
    tax: 0,
    pat: 235000,
    cashClosing: 5000000,
    heads: [],
    lines: [
      { serviceLineId: 'ta', code: 'TA', name: 'TA', revenue: 800000, direct: 400000, directOverheads: 50000, allocatedOverheads: 0, ebitda: 350000, ebitdaPct: 0.4375 },
      { serviceLineId: 'ws', code: 'Workspace', name: 'Workspace', revenue: 200000, direct: 200000, directOverheads: 0, allocatedOverheads: 0, ebitda: 0, ebitdaPct: 0 },
    ],
    unmapped: [],
  },
  kpis: { revenue: 1000000, ebitda: 250000, ebitdaPct: 0.25, pat: 235000, cashClosing: 5000000, previous: { revenue: 800000, ebitda: 200000, ebitdaPct: 0.25, pat: 190000, cashClosing: 4000000 } },
  salary: {
    employees: 2,
    gross: 300000,
    hours: 300,
    billableHours: 250,
    unallocated: 0,
    customers: [
      { customer: 'Client A', kind: 'customer', hours: 200, cost: 200000, byLine: { ta: 200000 } },
      { customer: 'Acme-Internal', kind: 'internal', hours: 50, cost: 50000, byLine: { ta: 50000 } },
    ],
    byLine: { ta: 250000, unassigned: 50000 },
  },
  checks: [],
  notes: [],
} as unknown as MisSnapshot;

const lineName = (id: string) => ({ ta: 'TA', ws: 'Workspace', unassigned: 'No line yet' })[id] ?? id;

describe('DashboardView', () => {
  it('shows the KPI tiles with the change against last month', () => {
    render(<DashboardView snapshot={snapshot} lineName={lineName} />);
    expect(screen.getAllByText('₹10.0 L').length).toBeGreaterThan(0);
    expect(screen.getAllByText('25.0%').length).toBeGreaterThan(0);
    expect(screen.getAllByText('₹50.0 L').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/25 %/).length).toBeGreaterThan(0);
  });

  it('lists each service line, the unallocated corporate OH and the total', () => {
    render(<DashboardView snapshot={snapshot} lineName={lineName} />);
    expect(screen.getAllByText('Unallocated corporate OH').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Total').length).toBeGreaterThan(0);
    expect(screen.getAllByText('₹3,50,000').length).toBeGreaterThan(0);
    expect(screen.getAllByText('43.8%').length).toBeGreaterThan(0);
  });

  it('shows customers with internal time marked as overhead, and staff cost by line', () => {
    render(<DashboardView snapshot={snapshot} lineName={lineName} />);
    expect(screen.getByText('Client A')).toBeTruthy();
    expect(screen.getByText('(overhead)')).toBeTruthy();
    expect(screen.getByText('No line yet')).toBeTruthy();
  });

  it('leaves the customer cards out when no timesheet is applied', () => {
    render(<DashboardView snapshot={{ ...snapshot, salary: null }} lineName={lineName} />);
    expect(screen.queryByText('Customers')).toBeNull();
  });
});

describe('DashboardTab', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('with no trial balance shows the data strip and a short note, not a big empty card', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        const body = url.includes('/setup')
          ? { serviceLines: [], reportHeads: [{ id: 'h1' }], ledgerMap: {}, columns: [] }
          : url.includes('/uploads?')
            ? { uploads: [] }
            : { monthId: 'm1', manages: false, publishable: false, publishedVersionId: null, splits: [], unmatched: [], newColumns: [], uploads: { tb: null, timesheet: null }, snapshot: { checks: [], serviceLines: [], statement: { unmapped: [], lines: [] } } };
        return new Response(JSON.stringify(body), { status: 200 });
      }),
    );
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <DashboardTab bookId="b1" month="2026-04" onOpenMonth={() => undefined} />
      </QueryClientProvider>,
    );
    expect(await screen.findByText('No trial balance applied for Apr-26 yet. Upload Tally above to see the figures.')).toBeTruthy();
    expect(screen.getByText('Data for Apr-26')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Upload Tally' })).toBeTruthy();
    expect(screen.queryByText('REVENUE')).toBeNull();
  });
});
