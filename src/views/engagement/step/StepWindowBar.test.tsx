import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { StepWindowBar } from '@/views/engagement/step/StepWindowBar';

const base = { editSub: 'Step 6 · Acme', onSave: vi.fn(async () => {}) };

describe('StepWindowBar', () => {
  it('shows no bar to a reader when no window is set (owner, 2026-12-12)', () => {
    const { container } = render(<StepWindowBar {...base} value={null} canEdit={false} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('keeps "Not set" and "Set window" for a manager', () => {
    render(<StepWindowBar {...base} value={null} canEdit />);
    expect(screen.getByText('Not set')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Set window' })).toBeInTheDocument();
  });

  it('shows the dates to a reader when a window is set', () => {
    render(<StepWindowBar {...base} value={{ from: '2026-10-14', to: '2026-10-21' }} canEdit={false} />);
    expect(screen.getByText('From 14 Oct')).toBeInTheDocument();
    expect(screen.getByText('To 21 Oct')).toBeInTheDocument();
  });

  it('shows only the trailing action to a reader when no window is set', () => {
    render(<StepWindowBar {...base} value={null} canEdit={false} trailing={<button type="button">Copy for Assist</button>} />);
    expect(screen.getByRole('button', { name: 'Copy for Assist' })).toBeInTheDocument();
    expect(screen.queryByText('Window')).not.toBeInTheDocument();
    expect(screen.queryByText('Not set')).not.toBeInTheDocument();
  });
});
