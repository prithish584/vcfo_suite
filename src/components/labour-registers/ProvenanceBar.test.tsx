import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ProvenanceBar } from './ProvenanceBar';

describe('ProvenanceBar for a batch not built yet', () => {
  it('shows the one-line summary and not the old sentence', () => {
    render(<ProvenanceBar periodLabel="November 2026" status="open" summaryLine="Nov 2026 · Inputs 0 of 5 · Registers 0" />);
    expect(screen.getByText('Nov 2026 · Inputs 0 of 5 · Registers 0')).toBeInTheDocument();
    expect(screen.queryByText(/Nothing is generated/)).toBeNull();
  });
});
