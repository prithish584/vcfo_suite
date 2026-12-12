import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { ComplianceMatrix } from '@/views/compliances/ComplianceMatrix';
import type { FilingRow } from '@/lib/compliance/filings';

// 12 Dec 2026, 11:30 IST.
const NOW = new Date('2026-12-12T06:00:00Z');

let seq = 0;
function row(over: Partial<FilingRow>): FilingRow {
  seq += 1;
  return {
    id: `r${seq}`,
    engagementId: 'e1',
    companyName: 'Ember Foods Private Limited',
    compliance: 'GST',
    particular: 'GSTR-1 Filing',
    authority: 'GST',
    frequency: 'monthly',
    dueDate: '2026-12-11',
    filedOn: null,
    periodLabel: null,
    fyLabel: null,
    rawStatus: 'upcoming',
    obligationId: 'gst-gstr1',
    windowFrom: null,
    windowTo: null,
    ...over,
  };
}

const ROWS = [
  row({ id: 'g1', particular: 'GSTR-1 Filing', dueDate: '2026-12-11', filedOn: '2026-12-10', periodLabel: 'Nov 2026' }),
  row({ id: 'g3', particular: 'GSTR-3B Filing', obligationId: 'gst-gstr3b', dueDate: '2026-12-20', periodLabel: 'Nov 2026' }),
  row({ id: 't1', authority: 'IT', compliance: 'Income Tax', particular: 'TDS Payment', obligationId: 'it-tds', dueDate: '2026-12-07' }),
  row({ id: 'k1', engagementId: 'e2', companyName: 'Kaveri Foods Private Limited', authority: 'MCA', compliance: 'Companies Act, 2013', particular: 'Form MGT-7', obligationId: 'mca-mgt7', dueDate: '2026-12-15' }),
  row({ id: 'p1', authority: 'EPFO', compliance: 'Labour Laws', particular: 'EPF Return & Payment', obligationId: 'pf', dueDate: '2027-01-15' }),
];

const hrefOf = (r: FilingRow) => `/app/admin/compliances/obligations/${r.obligationId}/${r.id}`;

describe('ComplianceMatrix', () => {
  beforeEach(() => window.localStorage.clear());

  it('draws one row per client and one column per area in the period, in the fixed order', () => {
    render(<ComplianceMatrix rows={ROWS} now={NOW} hrefOf={hrefOf} personId="u1" />);
    expect(screen.getByText('Clients × compliances · December')).toBeInTheDocument();
    const heads = screen.getAllByRole('columnheader').map((h) => h.textContent);
    expect(heads).toEqual(['Client', 'GST', 'TDS', 'ROC']);
    expect(screen.getByText('Ember Foods')).toBeInTheDocument();
    expect(screen.getByText('Kaveri Foods')).toBeInTheDocument();
    // GST: one filed, one due on the 20th (8 days out), so grey 20.
    expect(screen.getByRole('button', { name: 'Ember Foods · GST · next due 20' })).toHaveClass('bg-surface-sunken');
    expect(screen.getByRole('button', { name: 'Ember Foods · TDS · overdue' })).toHaveTextContent('!');
    expect(screen.getByRole('button', { name: 'Kaveri Foods · ROC · next due 15' })).toHaveClass('bg-warning-soft');
    expect(screen.getByTitle('ROC · not applicable')).toHaveClass('border-line');
    expect(screen.getByText('1–2 of 2')).toBeInTheDocument();
    for (const word of ['Filed', 'Due soon', 'Overdue', 'Upcoming', 'Not applicable']) expect(screen.getByText(word)).toBeInTheDocument();
  });

  it('opens a pop-up with each form, its due date and status, linking to the filing page', () => {
    render(<ComplianceMatrix rows={ROWS} now={NOW} hrefOf={hrefOf} personId="u1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Ember Foods · GST · next due 20' }));
    const pop = screen.getByRole('dialog', { name: 'Ember Foods · GST' });
    const links = within(pop).getAllByRole('link');
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      '/app/admin/compliances/obligations/gst-gstr1/g1',
      '/app/admin/compliances/obligations/gst-gstr3b/g3',
    ]);
    expect(links[0]).toHaveTextContent('GSTR-1');
    expect(links[0]).toHaveTextContent('Due 11 Dec · Nov 2026');
    // The shared status chip speaks the six words, so a filed filing reads Done.
    expect(links[0]).toHaveTextContent('Done');
    expect(links[1]).toHaveTextContent('GSTR-3B');
    expect(links[1]).toHaveTextContent('Due 20 Dec');
  });

  it('switches to the year and remembers the pick per person', () => {
    const { unmount } = render(<ComplianceMatrix rows={ROWS} now={NOW} hrefOf={hrefOf} personId="u1" />);
    fireEvent.click(screen.getByRole('tab', { name: 'Year' }));
    expect(screen.getByText('Clients × compliances · FY 2026-27')).toBeInTheDocument();
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Client', 'GST', 'TDS', 'PF', 'ROC']);
    unmount();
    render(<ComplianceMatrix rows={ROWS} now={NOW} hrefOf={hrefOf} personId="u1" />);
    expect(screen.getByRole('tab', { name: 'Year' })).toHaveAttribute('aria-selected', 'true');

  });

  it('says so when nothing is due in the period', () => {
    render(<ComplianceMatrix rows={[]} now={NOW} hrefOf={hrefOf} />);
    expect(screen.getByText('No filings due in this period')).toBeInTheDocument();
  });
});
