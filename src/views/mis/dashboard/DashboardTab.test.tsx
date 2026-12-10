import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { MisSnapshot } from '@/lib/mis/model';
import { DashboardTab, DashboardView } from './DashboardTab';
import { splitNote } from './SectionPanel';

/** The dashboard from one snapshot (sample figures), and the tab around it. */

const snapshot = {
  orgName: 'Acme',
  // These tests read the standard look; every book has the SBC look unless it chose this one (7 Dec 2026).
  dashboardStyle: 'standard' as const,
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

/** The viewer's stored Chart view choice (src/hooks/use-mis-views.ts), for tests of views other than the defaults. */
const VIEWS_KEY = 'vcfo.mis.views.v4';
const storeViews = (param: string) => window.localStorage.setItem(VIEWS_KEY, param);

describe('DashboardView', () => {
  afterEach(() => {
    try {
      window.localStorage.clear();
    } catch {
      // no storage
    }
  });

  it('draws the SBC look for a book that chose no look', () => {
    const { container } = wrap(<DashboardView snapshot={{ ...snapshot, dashboardStyle: undefined } as never} />);
    const root = container.firstElementChild as HTMLElement;
    expect(root.getAttribute('style') ?? '').toContain('--');
  });

  it('splits the month into three sections, each with its own Chart view menu and an Expand link', () => {
    wrap(<DashboardView snapshot={snapshot} expandHref={(section, view) => `/x/view?section=${section}&view=${view}`} />);
    expect(screen.getByText('Organisation level')).toBeTruthy();
    expect(screen.getByText('Client level')).toBeTruthy();
    expect(screen.getByText('Service line level')).toBeTruthy();
    // P&L Composition, Cost by Client and Cost by Service Line open by default.
    const org = screen.getByLabelText('Chart view for Organisation level') as HTMLSelectElement;
    expect(org.value).toBe('composition');
    expect((screen.getByLabelText('Chart view for Client level') as HTMLSelectElement).value).toBe('cost');
    expect((screen.getByLabelText('Chart view for Service line level') as HTMLSelectElement).value).toBe('cost');
    // The Organisation level offers two views (owner, 10 Dec 2026); the other sections offer four.
    expect([...org.options].map((o) => o.textContent)).toEqual(['P&L Composition', 'Monthly vs YTD']);
    expect((screen.getByLabelText('Chart view for Client level') as HTMLSelectElement).options).toHaveLength(4);
    const expand = screen.getAllByRole('link', { name: /Expand/ });
    expect(expand.map((a) => a.getAttribute('href'))).toEqual(['/x/view?section=org&view=composition', '/x/view?section=clients&view=cost', '/x/view?section=lines&view=cost']);
    expect(expand[0].getAttribute('target')).toBe('_blank');
  });

  it('each section has a Chart type menu with the types that suit its view, and the choice is remembered', () => {
    storeViews('org:composition');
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
    storeViews('org:composition,clients:cost,lines:revenue');
    wrap(<DashboardView snapshot={snapshot} />);
    expect(screen.getByText('Organisation P&L summary')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Chart view for Organisation level'), { target: { value: 'mvy' } });
    // The table's title is Monthly vs YTD now (the menu's option has the same words, so it is left out).
    const org = screen.getByRole('region', { name: 'Organisation level' });
    expect(within(org).getAllByText('Monthly vs YTD').filter((el) => el.tagName !== 'OPTION').length).toBeGreaterThan(0);
    expect(screen.queryByText('Organisation P&L summary')).toBeNull();
    expect((screen.getByLabelText('Chart view for Service line level') as HTMLSelectElement).value).toBe('revenue');
    expect(window.localStorage.getItem(VIEWS_KEY)).toBe('org:mvy,clients:cost,lines:revenue');
  });

  it('draws a stored Cost Structure or Profit Contribution choice as P&L Composition', () => {
    for (const view of ['cost', 'contribution']) {
      storeViews(`org:${view}`);
      const { unmount } = wrap(<DashboardView snapshot={snapshot} />);
      expect((screen.getByLabelText('Chart view for Organisation level') as HTMLSelectElement).value).toBe('composition');
      expect(screen.getByText('Organisation P&L summary')).toBeTruthy();
      expect(screen.queryByText('Cost structure')).toBeNull();
      expect(screen.queryByText('Profit contribution')).toBeNull();
      unmount();
    }
  });

  it('keeps the dashboard table short: main lines, this month’s columns and the total, with a link to the full table', () => {
    storeViews('lines:revenue');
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
    storeViews('org:composition');
    wrap(<DashboardView snapshot={snapshot} />);
    const table = screen.getByText('Organisation P&L summary').parentElement!.querySelector('table')!;
    const labels = [...table.querySelectorAll('tbody tr:not([data-pad])')].map((tr) => tr.querySelector('td')!.textContent);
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
    // The note under the table shows its first sentence; the rest is behind More (and on hover).
    const clients = screen.getByRole('region', { name: 'Client level' });
    expect(within(clients).queryByText(/Other overheads are costs not related to any specific client/)).toBeNull();
    fireEvent.click(within(clients).getByRole('button', { name: 'More' }));
    expect(within(clients).getAllByText(/Other overheads are costs not related to any specific client/).length).toBeGreaterThan(0);
  });

  it('pads the three tables to one row count with their totals on the last row, like the Excel MIS sheet', () => {
    // P&L Composition (seven rows), Cost by Client (three) and Revenue by Service Line (three).
    storeViews('org:composition,clients:cost,lines:revenue');
    wrap(<DashboardView snapshot={snapshot} />);
    const tables = ['Organisation level', 'Client level', 'Service line level'].map((name) => screen.getByRole('region', { name }).querySelector('table')!);
    const rows = tables.map((t) => [...t.querySelectorAll('tbody tr')]);
    // Same number of rows in every table (the longest short table: the P&L's seven).
    expect(rows.map((r) => r.length)).toEqual([7, 7, 7]);
    // Each table's total sits on the same row, the last one, and nothing follows it.
    const totalAt = rows.map((r) => r.findIndex((tr) => tr.className.includes('bg-highlight-soft')));
    expect(totalAt).toEqual([6, 6, 6]);
    // The padding rows sit between the body and the closing rows, carry no text, and show only where
    // the sections are side by side (xl); stacked, a table ends at its total.
    const client = rows[1].map((tr) => (tr.hasAttribute('data-pad') ? 'pad' : tr.querySelector('td')!.textContent));
    expect(client).toEqual(['Client A', 'pad', 'pad', 'pad', 'pad', 'Staff cost charged to clients', 'Total cost']);
    for (const tr of rows.flat().filter((tr) => tr.hasAttribute('data-pad'))) {
      expect(tr.className).toContain('hidden');
      expect(tr.className).toContain('xl:table-row');
      expect(tr.getAttribute('aria-hidden')).toBe('true');
      expect(tr.textContent?.trim()).toBe('');
    }
  });

  it('keeps the three sections on one subgrid so their parts start on the same line', () => {
    wrap(<DashboardView snapshot={snapshot} />);
    for (const name of ['Organisation level', 'Client level', 'Service line level']) {
      const section = screen.getByRole('region', { name });
      expect(section.className).toContain('xl:grid-rows-subgrid');
      expect(section.className).toContain('xl:row-span-5');
    }
  });

  it('puts Chart view, Chart type and Expand on one row with small labels inside the boxes', () => {
    wrap(<DashboardView snapshot={snapshot} expandHref={(section, view) => `/x/view?section=${section}&view=${view}`} />);
    const view = screen.getByLabelText('Chart view for Client level');
    const row = view.closest('label')!.parentElement!;
    expect(row.className).toContain('xl:flex-nowrap');
    expect(within(row).getByText('View')).toBeTruthy();
    expect(within(row).getByText('Type')).toBeTruthy();
    expect(within(row).getByLabelText('Chart type for Client level')).toBeTruthy();
    expect(within(row).getByRole('link', { name: /Expand/ })).toBeTruthy();
  });

  it('says what to upload when no timesheet is applied', () => {
    wrap(<DashboardView snapshot={{ ...snapshot, salary: null }} />);
    expect(screen.getByText(/Upload the entomo timesheet/)).toBeTruthy();
  });
});

describe('splitNote', () => {
  it('splits a note after its first sentence, not inside a figure or an abbreviation', () => {
    expect(splitNote('YTD excludes Jun-26: no figures uploaded yet. Staff cost is split by hours.')).toEqual({
      first: 'YTD excludes Jun-26: no figures uploaded yet.',
      rest: 'Staff cost is split by hours.',
    });
    expect(splitNote('Costs such as rent, e.g. the office, are ₹1.5 lakh.')).toEqual({ first: 'Costs such as rent, e.g. the office, are ₹1.5 lakh.', rest: '' });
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
