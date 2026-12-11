import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { HelpHint } from './help-hint';

describe('HelpHint', () => {
  it('names the button with the helper text, so it is not lost to a screen reader', () => {
    render(<HelpHint text="Drag anywhere to move the map" />);
    expect(screen.getByRole('button', { name: 'Drag anywhere to move the map' })).toBeInTheDocument();
  });
});
