import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MisHeader, periodRange } from './MisHeader';

/** The top of the MIS page: logos, title, client, period and YTD, with the page's controls inside. */

describe('MisHeader', () => {
  it('shows both logos, the title, the client, the period and YTD, and holds the controls', () => {
    render(
      <MisHeader orgName="Demo Northwind Advisory" month="2026-11" ytd={{ from: '2026-04', to: '2026-11', months: ['2026-11'], missing: ['2026-04'] } as never}>
        <button type="button">Export</button>
      </MisHeader>,
    );
    expect(screen.getByText('Monthly MIS Dashboard')).toBeTruthy();
    expect(screen.getByText('Demo Northwind Advisory')).toBeTruthy();
    expect(screen.getAllByAltText('VCFO Suite').length).toBeGreaterThan(0);
    expect(screen.getByText(/Period 1-Nov-2026 to 30-Nov-2026 · YTD 1-Apr-2026 to 30-Nov-2026 · INR/)).toBeTruthy();
    expect(screen.getByText(/YTD excludes Apr-26/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Export' })).toBeTruthy();
    expect(screen.queryByRole('radio', { name: /USD/ })).toBeNull();
  });

  it('writes a period from the first day of the first month to the last day of the last', () => {
    expect(periodRange('2027-02')).toBe('1-Feb-2027 to 28-Feb-2027');
    expect(periodRange('2026-04', '2027-03')).toBe('1-Apr-2026 to 31-Mar-2027');
  });
});
