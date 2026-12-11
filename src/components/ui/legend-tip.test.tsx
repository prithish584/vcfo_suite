/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LegendTip } from './legend-tip';

describe('LegendTip', () => {
  it('draws only a small (i) button; the legend is not in the page until asked for', () => {
    render(<LegendTip label="Colour key">Done · Stuck</LegendTip>);
    expect(screen.getByRole('button', { name: 'Colour key' })).toBeInTheDocument();
    expect(screen.queryByText('Done · Stuck')).toBeNull();
  });
});
