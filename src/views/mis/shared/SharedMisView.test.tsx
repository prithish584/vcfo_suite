import { afterEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { MisSnapshot } from '@/lib/mis/model';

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
  try {
    window.localStorage.clear();
  } catch {
    // no storage
  }
});

describe('SharedMisView', () => {
  it('is laid out as the PDF: header, KPI tiles, the three sections side by side with both menus, and the notes strip', () => {
    render(<SharedMisView shared={shared} token="tok123" />);
    expect(screen.getByText('Monthly MIS Dashboard')).toBeTruthy();
    expect(screen.getByText(/Version v4, published 2 May 2026/)).toBeTruthy();
    for (const band of ['Profitability – Organisation Level', 'Profitability – Client Level', 'Profitability – Service line Level']) expect(screen.getByText(band)).toBeTruthy();
    expect(screen.getByLabelText('Chart view for Client level')).toBeTruthy();
    expect(screen.getByLabelText('Chart type for Service line level')).toBeTruthy();
    expect(screen.getByText('CFO Management Notes & Action Items')).toBeTruthy();
    expect(screen.getByText('Needs Decision')).toBeTruthy();
    expect(screen.getByText('Reprice Workspace.')).toBeTruthy();
    expect(screen.queryByText(/Upload data|Send email|Delete MIS|Full table/)).toBeNull();
  });

  it('always draws in the light report colours, with three equal columns whose cards share the row lines', () => {
    const { container } = render(<SharedMisView shared={shared} token="tok123" />);
    const root = container.firstElementChild as HTMLElement;
    expect(root.getAttribute('data-theme')).toBe('light');
    expect(root.style.colorScheme).toBe('light');
    const cards = screen.getAllByRole('region').filter((r) => r.tagName === 'SECTION' && /level$/.test(r.getAttribute('aria-label') ?? ''));
    expect(cards).toHaveLength(3);
    expect((cards[0].parentElement as HTMLElement).style.gridTemplateColumns).toBe('repeat(3, minmax(0, 1fr))');
    for (const card of cards) expect(card.style.gridTemplateRows).toBe('subgrid');
  });

  it('shows the full table of the chosen view, with every row and the total', () => {
    render(<SharedMisView shared={shared} token="tok123" />);
    // The page opens on the three cost views; the visitor picks P&L Composition for the organisation.
    fireEvent.change(screen.getByLabelText('Chart view for Organisation level'), { target: { value: 'composition' } });
    expect(screen.getByText('Organisation P&L summary')).toBeTruthy();
    expect(screen.getAllByText('₹10,00,000').length).toBeGreaterThan(0);
    // The row the app's short dashboard table leaves out is here, as in the PDF.
    expect(screen.getByText('Unallocated corporate OH / not on a line')).toBeTruthy();
  });

  it('downloads follow the visitor’s choices', () => {
    render(<SharedMisView shared={shared} token="tok123" />);
    fireEvent.change(screen.getByLabelText('Chart view for Organisation level'), { target: { value: 'mvy' } });
    expect(screen.getByText('Monthly vs YTD', { selector: 'h3' })).toBeTruthy();
    const pdf = screen.getByRole('link', { name: 'Download PDF' }).getAttribute('href')!;
    expect(pdf.startsWith('/api/public/mis/tok123/export?kind=pdf&')).toBe(true);
    // The sections the visitor left alone stay on the default cost views.
    expect(decodeURIComponent(pdf)).toContain('views=org:mvy,clients:cost,lines:cost');
    expect(screen.getByRole('link', { name: 'Download Excel' }).getAttribute('href')).toContain('kind=report');
  });
});
