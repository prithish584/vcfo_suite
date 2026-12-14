/** @vitest-environment jsdom */

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

vi.mock('./HomeBoard', () => ({
  default: ({ onClassic }: { onClassic?: () => void }) => (
    <button type="button" onClick={onClassic}>
      Back to the old Home
    </button>
  ),
}));

import { HomeSwitch } from './HomeSwitch';
import { HOME_SWITCH_KEY } from '@/lib/home/widgets';

/** P5: the old Home stays the default; the switch turns the board on and off in this browser. */
describe('Home switch', () => {
  beforeEach(() => window.localStorage.clear());

  it('shows the old Home on day one', () => {
    render(<HomeSwitch legacy={<p>old home</p>} />);
    expect(screen.getByText('old home')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try the new Home' })).toBeInTheDocument();
  });

  it('turns the board on and back off, and keeps the choice', () => {
    const first = render(<HomeSwitch legacy={<p>old home</p>} />);
    fireEvent.click(screen.getByRole('button', { name: 'Try the new Home' }));
    expect(screen.queryByText('old home')).toBeNull();
    expect(window.localStorage.getItem(HOME_SWITCH_KEY)).toBe('1');
    first.unmount();
    render(<HomeSwitch legacy={<p>old home</p>} />);
    fireEvent.click(screen.getByRole('button', { name: 'Back to the old Home' }));
    expect(screen.getByText('old home')).toBeInTheDocument();
    expect(window.localStorage.getItem(HOME_SWITCH_KEY)).toBe('0');
  });
});
