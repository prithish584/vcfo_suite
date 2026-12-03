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

/** The view needs a query client for the US dollar rates (fetched only in USD). */
const wrap = (ui: React.ReactElement) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

describe('DashboardView', () => {
  afterEach(() => {
    try {
      window.localStorage.clear();
    } catch {
      // no storage
    }
  });

  it('splits the month into three sections, each with its own Chart view menu and an Expand link', () => {
    wrap(<DashboardView snapshot={snapshot} expandHref={(section, view) => `/x/view?section=${section}&view=${view}`} />);
    expect(screen.getByText('Organisation level')).toBeTruthy();
    expect(screen.getByText('Client level')).toBeTruthy();
    expect(screen.getByText('Service line level')).toBeTruthy();
    expect((screen.getByLabelText('Chart view for Organisation level') as HTMLSelectElement).value).toBe('composition');
    expect((screen.getByLabelText('Chart view for Client level') as HTMLSelectElement).value).toBe('cost');
    expect((screen.getByLabelText('Chart view for Service line level') as HTMLSelectElement).value).toBe('revenue');
    const expand = screen.getAllByRole('link', { name: /Expand/ });
    expect(expand.map((a) => a.getAttribute('href'))).toEqual(['/x/view?section=org&view=composition', '/x/view?section=clients&view=cost', '/x/view?section=lines&view=revenue']);
    expect(expand[0].getAttribute('target')).toBe('_blank');
  });

  it('each section has a Chart type menu with the types that suit its view, and the choice is remembered', () => {
    wrap(<DashboardView snapshot={snapshot} />);
    const org = screen.getByLabelText('Chart type for Organisation level') as HTMLSelectElement;
    expect([...org.options].map((o) => o.value)).toEqual(['donut', 'bar', 'line']);
    fireEvent.change(org, { target: { value: 'bar' } });
    expect((screen.getByLabelText('Chart type for Organisation level') as HTMLSelectElement).value).toBe('bar');
    expect(screen.getAllByLabelText('Bar graph').length).toBeGreaterThan(0);
    expect(window.localStorage.getItem('vcfo.mis.charts')).toBe('org:bar');
    fireEvent.change(screen.getByLabelText('Chart view for Organisation level'), { target: { value: 'mvy' } });
    expect((screen.getByLabelText('Chart type for Organisation level') as HTMLSelectElement).disabled).toBe(true);
  });

  it('shows exact amounts in the KPI tiles with the change against last month', () => {
    wrap(<DashboardView snapshot={snapshot} />);
    expect(screen.getAllByText('₹10,00,000').length).toBeGreaterThan(0);
    expect(screen.getAllByText('₹50,00,000').length).toBeGreaterThan(0);
    expect(screen.getAllByText('25.00%').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/25 %/).length).toBeGreaterThan(0);
    expect(screen.queryByText('₹10.0 L')).toBeNull();
  });

  it('switching a view changes that section’s chart and table and is remembered', () => {
    wrap(<DashboardView snapshot={snapshot} />);
    expect(screen.getByText('Organisation P&L summary')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Chart view for Organisation level'), { target: { value: 'contribution' } });
    expect(screen.getByText('Profit contribution')).toBeTruthy();
    expect(screen.queryByText('Organisation P&L summary')).toBeNull();
    expect((screen.getByLabelText('Chart view for Service line level') as HTMLSelectElement).value).toBe('revenue');
    expect(window.localStorage.getItem('vcfo.mis.views.v2')).toBe('org:contribution,clients:cost,lines:revenue');
  });

  it('keeps the dashboard table short: main lines, this month’s columns and the total, with a link to the full table', () => {
    wrap(<DashboardView snapshot={snapshot} expandHref={(section, view) => `/x/view?section=${section}&view=${view}`} />);
    // Revenue by Service Line: name, revenue, EBITDA and margin this month; the YTD columns and the
    // unallocated row are on the Expand page only.
    expect(screen.getAllByText('₹3,50,000').length).toBeGreaterThan(0);
    expect(screen.getAllByText('43.75%').length).toBeGreaterThan(0);
    expect(screen.queryByText('Unallocated corporate OH / not on a line')).toBeNull();
    expect(screen.queryByText(/^Revenue YTD/)).toBeNull();
    expect(screen.queryByText(/Show all/)).toBeNull();
    const full = screen.getAllByRole('link', { name: 'Full table ›' });
    expect(full.map((a) => a.getAttribute('href'))).toContain('/x/view?section=lines&view=revenue');
  });

  it('keeps the P&L rows in their own order on the dashboard (EBITDA between Overheads and Other income)', () => {
    wrap(<DashboardView snapshot={snapshot} />);
    const table = screen.getByText('Organisation P&L summary').parentElement!.querySelector('table')!;
    const labels = [...table.querySelectorAll('tbody tr')].map((tr) => tr.querySelector('td')!.textContent);
    expect(labels).toEqual(['Revenue', 'Direct costs', 'Overheads', 'EBITDA', 'Other income', 'Depreciation + Interest', 'PAT']);
  });

  it('without a sales file the client section shows staff cost, not internal time (hours are on the Expand page)', () => {
    wrap(<DashboardView snapshot={snapshot} />);
    expect(screen.getAllByText('Client A').length).toBeGreaterThan(0);
    expect(screen.queryByText('Acme-Internal')).toBeNull();
    expect(screen.getAllByText('₹2,00,000').length).toBeGreaterThan(0);
    expect(screen.queryByText('200 h')).toBeNull();
    fireEvent.change(screen.getByLabelText('Chart view for Client level'), { target: { value: 'ebitda' } });
    expect(screen.getByText(/Upload the month’s sales file/)).toBeTruthy();
  });

  it('with a sales file EBITDA by Client is revenue less staff cost', () => {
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
    wrap(<DashboardView snapshot={withSales} />);
    fireEvent.change(screen.getByLabelText('Chart view for Client level'), { target: { value: 'ebitda' } });
    // The dashboard keeps EBITDA this month and YTD, after each client's share of other overheads,
    // and says clearly that other overheads are spread over the clients by revenue.
    expect(screen.getByText('Total = firm EBITDA')).toBeTruthy();
    expect(screen.getAllByText(/Other overheads are costs not related to any specific client/).length).toBeGreaterThan(0);
  });

  it('says what to upload when no timesheet is applied', () => {
    wrap(<DashboardView snapshot={{ ...snapshot, salary: null }} />);
    expect(screen.getByText(/Upload the entomo timesheet/)).toBeTruthy();
  });
});

describe('DashboardTab', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('with no trial balance shows a short note pointing to Upload data, not a big empty card', async () => {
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
    expect(await screen.findByText('No trial balance applied for Apr-26 yet. Use Upload data at the top, then Upload Tally, to see the figures.')).toBeTruthy();
    expect(screen.queryByText(/Data for/)).toBeNull();
    expect(screen.queryByText('REVENUE')).toBeNull();
  });
});
