import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
const { LabourRegistersPage } = await import('./LabourRegistersPage');

describe('Labour registers home strip', () => {
  it('shows one low strip, an sr-only h1 and the Rules and checks link', () => {
    render(<LabourRegistersPage shellBase="/app/admin" stateCode="KL" period="2026-11" />);
    expect(screen.queryByText('Pick a state to open its registers')).toBeNull();
    expect(screen.queryByText('Pick a state.')).toBeNull();
    expect(screen.queryByText('States live')).toBeNull();
    const h1 = screen.getByRole('heading', { level: 1, name: 'Labour registers' });
    expect(h1).toHaveClass('sr-only');
    expect(screen.getByText(/\d+ states · \d+ forms · \d+ due in Kerala/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Rules and checks/ })).toBeInTheDocument();
  });

  it('keeps the map credit reachable behind an (i) button', () => {
    render(<LabourRegistersPage shellBase="/app/admin" stateCode="KL" period="2026-11" />);
    expect(screen.queryByText(/Map geometry/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Map credit and licence' })).toBeInTheDocument();
  });
});
