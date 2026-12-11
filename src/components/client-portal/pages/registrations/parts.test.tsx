import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { RegChip } from './parts';

describe('RegChip', () => {
  it('shows the due state as one status sign, not a word chip', () => {
    const { container } = render(<RegChip r={{ status: 'Overdue', notNeeded: false }} />);
    expect(screen.getByRole('img', { name: 'Overdue' }).className).toContain('border-danger');
    expect(container.textContent).toBe('');
  });

  it('calls a finished registration Granted in the sign label', () => {
    render(<RegChip r={{ status: 'Done', notNeeded: false }} />);
    expect(screen.getByRole('img', { name: 'Granted' })).toBeInTheDocument();
  });

  it('keeps who holds the work as plain muted text', () => {
    render(<RegChip r={{ status: 'Waiting', notNeeded: false }} />);
    expect(screen.getByText('Waiting').className).toContain('text-ink-muted');
    expect(screen.queryByRole('img')).toBeNull();
  });
});
