import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StatusCell } from '@/views/compliances/spectrum-parts';

describe('StatusCell', () => {
  it('shows a box and no word for a due state', () => {
    render(<StatusCell word="Overdue" />);
    expect(screen.getByRole('img', { name: 'Overdue' })).toBeInTheDocument();
    expect(screen.queryByText('Overdue')).toBeNull();
  });
  it('keeps a word that says who holds the work', () => {
    render(<StatusCell word="Waiting" />);
    expect(screen.getByText('Waiting')).toBeInTheDocument();
  });
});
