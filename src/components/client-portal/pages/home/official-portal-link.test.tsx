import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { OfficialPortalLink } from './official-portal-link';

describe('OfficialPortalLink', () => {
  it('opens the MCA portal for a CIN in a new tab', () => {
    render(<OfficialPortalLink kind="CIN" />);
    const a = screen.getByRole('link', { name: 'Official portal · MCA' });
    expect(a).toHaveAttribute('href', 'https://www.mca.gov.in/');
    expect(a).toHaveAttribute('target', '_blank');
    expect(a.getAttribute('rel')).toContain('noopener');
  });

  it('opens the income tax portal for a PAN', () => {
    render(<OfficialPortalLink kind="PAN" />);
    expect(screen.getByRole('link', { name: 'Official portal · Income tax' })).toHaveAttribute('href', 'https://www.incometax.gov.in/');
  });
});
