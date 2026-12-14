import { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { DashRanges } from '@/lib/compliance/filing-report/filing-dashboard';
import type { ReportRow } from '@/lib/compliance/filing-report/filing-report';
import { FilingsDashboard } from './FilingsDashboard';

const TODAY = '2026-12-12';
const row = (o: Partial<ReportRow>): ReportRow => ({
  dueDate: '2026-12-20', client: 'Acme Advisory Pvt Ltd', area: 'GST', filing: 'GSTR-3B', period: 'Nov 2026', frequency: 'monthly',
  filedOn: null, reference: null, status: 'Not started', proofFiles: 0, ...o,
});
const rows: ReportRow[] = [
  row({ filing: 'GSTR-1', period: 'Apr 2026', dueDate: '2026-05-11', filedOn: '2026-05-09' }),
  row({ filing: 'GSTR-1', period: 'Oct 2026', dueDate: '2026-11-11', filedOn: '2026-11-10' }),
  row({ filing: 'GSTR-3B', period: 'Nov 2026', dueDate: '2026-12-20' }),
  row({ filing: 'TDS return 24Q', area: 'Income tax', frequency: 'quarterly', period: 'Jul–Sep 2026', dueDate: '2026-10-31', filedOn: '2026-10-30' }),
  row({ filing: 'AOC-4', area: 'MCA', frequency: 'annual', period: 'FY 2025-26', dueDate: '2026-10-29', filedOn: '2026-10-27' }),
];

function Harness() {
  const [ranges, setRanges] = useState<DashRanges>({});
  return <FilingsDashboard rows={rows} fyLabel="FY 2026-27" today={TODAY} ranges={ranges} onRangesChange={setRanges} />;
}

describe('FilingsDashboard From / To', () => {
  it('puts From and To buttons on each panel banner', () => {
    render(<Harness />);
    const monthly = screen.getByRole('region', { name: 'Monthly Compliances' });
    expect(within(monthly).getByRole('button', { name: 'From month: Apr 2026' })).toBeInTheDocument();
    expect(within(monthly).getByRole('button', { name: 'To month: Nov 2026' })).toBeInTheDocument();
    const quarterly = screen.getByRole('region', { name: 'Quarterly Compliances' });
    expect(within(quarterly).getByRole('button', { name: /^From quarter: Q1/ })).toBeInTheDocument();
    const annual = screen.getByRole('region', { name: 'Annual Compliances' });
    expect(within(annual).getByRole('button', { name: 'From year: FY 2026-27' })).toBeInTheDocument();
  });

  it('narrows the panel to the months picked, keeps months with nothing due out of reach, and resets', async () => {
    render(<Harness />);
    const monthly = screen.getByRole('region', { name: 'Monthly Compliances' });
    expect(within(monthly).getByText(/Pie counts all 3 monthly filings in FY 2026-27/)).toBeInTheDocument();

    fireEvent.click(within(monthly).getByRole('button', { name: 'From month: Apr 2026' }));
    const grid = await screen.findByRole('dialog', { name: /from month/ });
    expect(within(grid).getByRole('button', { name: /Dec/ })).toBeDisabled();
    fireEvent.click(within(grid).getByRole('button', { name: /Oct/ }));

    expect(within(monthly).getByRole('button', { name: 'From month: Oct 2026' })).toBeInTheDocument();
    expect(within(monthly).getByText(/Pie counts all 2 monthly filings in Oct–Nov 2026/)).toBeInTheDocument();

    fireEvent.click(within(monthly).getByRole('button', { name: 'To month: Nov 2026' }));
    const toGrid = await screen.findByRole('dialog', { name: /to month/ });
    // To cannot be before From.
    expect(within(toGrid).getByRole('button', { name: /Sep/ })).toBeDisabled();
    fireEvent.click(within(toGrid).getByRole('button', { name: 'Reset to the whole year' }));
    expect(within(monthly).getByRole('button', { name: 'From month: Apr 2026' })).toBeInTheDocument();
    expect(within(monthly).getByText(/Pie counts all 3 monthly filings in FY 2026-27/)).toBeInTheDocument();
  });
});
