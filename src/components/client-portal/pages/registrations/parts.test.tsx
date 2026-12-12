import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { CLIENT_REG_WORD, type ClientRegStatus } from '@/lib/registrations/client-status';
import { RegChip } from './parts';

const r = (status: ClientRegStatus, notNeeded = false) => ({ client: { status, word: CLIENT_REG_WORD[status] }, notNeeded });

describe('RegChip', () => {
  it('shows the client status word beside its sign', () => {
    const { container } = render(<RegChip r={r('needs-you')} />);
    expect(container.textContent).toBe('We need something from you');
    expect(container.querySelector('svg')).not.toBeNull();
  });

  it('names an approved registration Approved, never Granted or Registered', () => {
    render(<RegChip r={r('approved')} signOnly />);
    expect(screen.getByRole('img', { name: 'Approved' })).toBeInTheDocument();
  });

  it('keeps Not needed as a plain muted word', () => {
    render(<RegChip r={r('approved', true)} />);
    expect(screen.getByText('Not needed').className).toContain('text-ink-muted');
  });

  it('can show the short word', () => {
    const { container } = render(<RegChip r={r('filed')} short />);
    expect(container.textContent).toBe('Filed');
  });
});
