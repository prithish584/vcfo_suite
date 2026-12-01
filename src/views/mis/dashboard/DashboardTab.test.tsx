import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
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
  afterEach(() => {
    try {
      window.localStorage.clear();
    } catch {
      // no storage
    }
  });

  it('splits the month into three sections, each with its own View as menu', () => {
    render(<DashboardView snapshot={snapshot} lineName={lineName} />);
    expect(screen.getByText('1 · Organisation level')).toBeTruthy();
    expect(screen.getByText('2 · Client level cost')).toBeTruthy();
    expect(screen.getByText('3 · Service line revenue')).toBeTruthy();
    expect((screen.getByLabelText('View organisation level as') as HTMLSelectElement).value).toBe('line');
    expect((screen.getByLabelText('View client level as') as HTMLSelectElement).value).toBe('bar');
    expect((screen.getByLabelText('View service line as') as HTMLSelectElement).value).toBe('donut');
  });

  it('shows exact amounts in the KPI tiles with the change against last month', () => {
    render(<DashboardView snapshot={snapshot} lineName={lineName} />);
    expect(screen.getAllByText('₹10,00,000').length).toBeGreaterThan(0);
    expect(screen.getAllByText('₹50,00,000').length).toBeGreaterThan(0);
    expect(screen.getAllByText('25.00%').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/25 %/).length).toBeGreaterThan(0);
    expect(screen.queryByText('₹10.0 L')).toBeNull();
  });

  it('switching a section view redraws that section only and is remembered', () => {
    render(<DashboardView snapshot={snapshot} lineName={lineName} />);
    fireEvent.change(screen.getByLabelText('View organisation level as'), { target: { value: 'donut' } });
    expect((screen.getByLabelText('View organisation level as') as HTMLSelectElement).value).toBe('donut');
    expect((screen.getByLabelText('View service line as') as HTMLSelectElement).value).toBe('donut');
    expect(screen.getAllByText('Profit (PAT)').length).toBeGreaterThan(0);
    expect(window.localStorage.getItem('vcfo.mis.views')).toBe('org:donut,clients:bar,lines:donut');
  });

  it('lists each service line, the unallocated corporate OH and the total, with EBITDA % to two places', () => {
    render(<DashboardView snapshot={snapshot} lineName={lineName} />);
    expect(screen.getAllByText('Unallocated corporate OH').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Total').length).toBeGreaterThan(0);
    expect(screen.getAllByText('₹3,50,000').length).toBeGreaterThan(0);
    expect(screen.getAllByText('43.75%').length).toBeGreaterThan(0);
    expect(screen.getByText('No line yet')).toBeTruthy();
  });

  it('without a sales file the client section shows hours and staff cost, not internal time', () => {
    render(<DashboardView snapshot={snapshot} lineName={lineName} />);
    expect(screen.getAllByText('Client A').length).toBeGreaterThan(0);
    expect(screen.queryByText('Acme-Internal')).toBeNull();
    expect(screen.getAllByText('200 h').length).toBeGreaterThan(0);
  });

  it('with a sales file the client section shows revenue, staff cost and margin', () => {
    const withSales = {
      ...snapshot,
      clients: {
        source: 'zoho',
        revenue: 450000.5,
        rows: [
          { customer: 'Client A', revenue: 400000.5, hours: 200, cost: 200000, margin: 200000.5 },
          { customer: 'Client B', revenue: 50000, hours: null, cost: null, margin: 50000 },
        ],
      },
    } as MisSnapshot;
    render(<DashboardView snapshot={withSales} lineName={lineName} />);
    expect(screen.getByText('2 · Client level revenue')).toBeTruthy();
    expect(screen.getByText('Revenue from Zoho Books, staff cost from entomo')).toBeTruthy();
    expect(screen.getAllByText('₹4,00,000.50').length).toBeGreaterThan(0);
    expect(screen.getAllByText('₹2,00,000.50').length).toBeGreaterThan(0);
  });

  it('says there are no client figures when no timesheet is applied', () => {
    render(<DashboardView snapshot={{ ...snapshot, salary: null }} lineName={lineName} />);
    expect(screen.getByText(/No client figures this month/)).toBeTruthy();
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
