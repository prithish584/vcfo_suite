import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { StatusBox } from './status-box';

describe('StatusBox', () => {
  it('names each state for screen readers and colours the box by state', () => {
    const { rerender } = render(<StatusBox state="overdue" />);
    expect(screen.getByRole('img', { name: 'Overdue' }).className).toContain('border-danger');
    rerender(<StatusBox state="soon" />);
    expect(screen.getByRole('img', { name: 'Due soon' }).className).toContain('border-warning');
    rerender(<StatusBox state="todo" />);
    expect(screen.getByRole('img', { name: 'Not due yet' }).className).toContain('border-line-strong');
  });

  it('draws a tick only when done, and takes a custom label', () => {
    const { container, rerender } = render(<StatusBox state="done" label="Filed on 7 Nov" />);
    expect(screen.getByRole('img', { name: 'Filed on 7 Nov' })).toBeInTheDocument();
    expect(container.querySelector('svg')).not.toBeNull();
    rerender(<StatusBox state="todo" />);
    expect(container.querySelector('svg')).toBeNull();
  });
});
