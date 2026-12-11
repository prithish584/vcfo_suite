import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { StatusChip } from './spectrum';

describe('StatusChip', () => {
  it('is one status sign per bucket, with the word kept as its label', () => {
    const { container, rerender } = render(<StatusChip s="over" />);
    expect(screen.getByRole('img', { name: 'Overdue' }).className).toContain('border-danger');
    expect(container.textContent).toBe('');
    rerender(<StatusChip s="due" />);
    expect(screen.getByRole('img', { name: 'Due soon' }).className).toContain('border-warning');
    rerender(<StatusChip s="ok" />);
    expect(screen.getByRole('img', { name: 'Filed' })).toBeInTheDocument();
    rerender(<StatusChip s="up" />);
    expect(screen.getByRole('img', { name: 'Upcoming' }).className).toContain('border-line-strong');
  });
});
