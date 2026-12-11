import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';

describe('ConfirmDialog', () => {
  it('runs onConfirm when the main button is pressed', () => {
    const onConfirm = vi.fn();
    render(<ConfirmDialog open onOpenChange={() => {}} title="Cancel this list?" body="Reminders stop." confirm="Cancel list" onConfirm={onConfirm} />);
    expect(screen.getByText('Reminders stop.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel list' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('does not run onConfirm on Cancel', () => {
    const onConfirm = vi.fn();
    const onOpenChange = vi.fn();
    render(<ConfirmDialog open onOpenChange={onOpenChange} title="Sure?" confirm="Yes" onConfirm={onConfirm} />);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onConfirm).not.toHaveBeenCalled();
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
