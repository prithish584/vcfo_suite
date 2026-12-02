import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { MisSnapshot } from '@/lib/mis/model';

const search = { value: new URLSearchParams() };
vi.mock('next/navigation', () => ({ useSearchParams: () => search.value, usePathname: () => '/mis/s/tok123' }));
const { SharedMisView } = await import('./SharedMisView');

/** The shared MIS page for the user's seniors: read-only dashboard, their own chart choices, downloads. */

const base = {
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

const snapshot = { ...base, notes: [{ category: 'margin', flag: 'needs_decision', text: 'Reprice Workspace.' }] } as MisSnapshot;
const shared = { snapshot, orgName: 'Acme', month: '2026-04', seq: 4, publishedAt: '2026-05-02T10:00:00Z', expiresAt: '2026-07-31T10:00:00Z' };

afterEach(() => {
  search.value = new URLSearchParams();
  try {
    window.localStorage.clear();
  } catch {
    // no storage
  }
});

describe('SharedMisView', () => {
  it('shows the header, the version, the three sections with both menus, and the CFO notes', () => {
    render(<SharedMisView shared={shared} token="tok123" />);
    expect(screen.getByText('Monthly MIS Dashboard')).toBeTruthy();
    expect(screen.getByText(/Version v4 · published 2 May 2026/)).toBeTruthy();
    expect(screen.getByLabelText('Chart view for Client level')).toBeTruthy();
    expect(screen.getByLabelText('Chart type for Service line level')).toBeTruthy();
    expect(screen.getByText('Needs decision')).toBeTruthy();
    expect(screen.getByText('Reprice Workspace.')).toBeTruthy();
    expect(screen.queryByText(/Upload data|Send email|Delete MIS/)).toBeNull();
  });

  it('downloads follow the visitor’s choices', () => {
    render(<SharedMisView shared={shared} token="tok123" />);
    fireEvent.change(screen.getByLabelText('Chart view for Organisation level'), { target: { value: 'mvy' } });
    const pdf = screen.getByRole('link', { name: 'Download PDF' }).getAttribute('href')!;
    expect(pdf.startsWith('/api/public/mis/tok123/export?kind=pdf&')).toBe(true);
    expect(decodeURIComponent(pdf)).toContain('views=org:mvy,clients:cost,lines:revenue');
    expect(screen.getByRole('link', { name: 'Download Excel' }).getAttribute('href')).toContain('kind=report');
  });

  it('Full table opens one section at full width on the same page', () => {
    search.value = new URLSearchParams({ expand: 'lines', view: 'revenue' });
    render(<SharedMisView shared={shared} token="tok123" />);
    expect(screen.getByRole('link', { name: /Back to the MIS/ }).getAttribute('href')).toBe('/mis/s/tok123');
    expect(screen.getByText('Service line level')).toBeTruthy();
    expect(screen.queryByText('Organisation level')).toBeNull();
  });
});
