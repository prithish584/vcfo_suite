import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import {
  PreIncorporationNotice,
  PreIncorporationPortfolioNote,
} from '@/components/compliances/PreIncorporationNotice';

/* Owner taste pass (4 Dec 2026): one short centred line for every audience, no long copy. */
describe('PreIncorporationNotice', () => {
  it('prints one short line as a polite status for the client, never a lock-out', () => {
    render(<PreIncorporationNotice scope={{ audience: 'client', companyName: 'Acme' }} />);
    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('Starts after incorporation');
    expect(status.textContent).not.toMatch(/denied|no access|locked/i);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('prints the same line for staff, with or without a company name', () => {
    const { rerender } = render(
      <PreIncorporationNotice scope={{ audience: 'staff', companyName: 'Kestrel Robotics India Pvt Ltd' }} />,
    );
    expect(screen.getByRole('status').textContent).toBe('!Starts after incorporation');
    rerender(<PreIncorporationNotice scope={{ audience: 'staff', companyName: '  ' }} />);
    expect(screen.getByRole('status').textContent).toBe('!Starts after incorporation');
  });

  it('is a plain-edged notice, not a page fill', () => {
    render(<PreIncorporationNotice scope={{ audience: 'client' }} />);
    const status = screen.getByRole('status');
    expect(status.className).toContain('border-fine');
    expect(status.className).toContain('min-h-[72px]');
    expect(status.className).not.toContain('min-h-screen');
  });
});

describe('PreIncorporationPortfolioNote', () => {
  it('renders nothing for zero', () => {
    const { container } = render(<PreIncorporationPortfolioNote count={0} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('counts honestly, singular and plural', () => {
    const { rerender } = render(<PreIncorporationPortfolioNote count={1} />);
    expect(screen.getByText('1 engagement begins compliance after incorporation.')).toBeInTheDocument();
    rerender(<PreIncorporationPortfolioNote count={3} />);
    expect(screen.getByText('3 engagements begin compliance after incorporation.')).toBeInTheDocument();
  });
});
