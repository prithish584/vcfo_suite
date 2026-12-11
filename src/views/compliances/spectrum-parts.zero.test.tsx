/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import { CircleCheck } from 'lucide-react';
import { describe, expect, it, vi } from 'vitest';
import { FilterStrip, FlowCard } from './spectrum-parts';

describe('FilterStrip with only zeros', () => {
  const zero = [{ key: 'done', label: 'Done', value: 0, Icon: CircleCheck }];
  it('is not drawn when every number is 0 and nothing is picked', () => {
    render(<FilterStrip items={zero} value="" onChange={vi.fn()} />);
    expect(screen.queryByRole('group', { name: 'Filter by state' })).toBeNull();
  });
  it('stays while a filter is picked, so it can be cleared', () => {
    render(<FilterStrip items={zero} value="done" onChange={vi.fn()} />);
    expect(screen.getByRole('group', { name: 'Filter by state' })).toBeInTheDocument();
  });
  it('is drawn when a number is above 0', () => {
    render(<FilterStrip items={[{ ...zero[0]!, value: 2 }]} value="" onChange={vi.fn()} />);
    expect(screen.getByRole('button', { name: /Done/ })).toBeInTheDocument();
  });
});

describe('FlowCard with only zeros', () => {
  it('becomes one line "This month: nothing yet"', () => {
    render(<FlowCard title="This month" steps={[{ label: 'Open', value: 0 }, { label: 'Filed', value: 0 }]} />);
    expect(screen.getByText('This month: nothing yet')).toBeInTheDocument();
  });
  it('keeps the card when a step has a number', () => {
    render(<FlowCard title="This month" steps={[{ label: 'Open', value: 3 }, { label: 'Filed', value: 0 }]} />);
    expect(screen.getByText('3')).toBeInTheDocument();
    expect(screen.queryByText(/nothing yet/)).toBeNull();
  });
});
