import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

const { LabourRegistersPage } = await import('./LabourRegistersPage');

const engagements = [
  { id: 'acme', name: 'Acme Pvt Ltd' },
  { id: 'birch', name: 'Birch LLP' },
];
const recent = [
  { id: 'b1', stateCode: 'KA', periodFrom: '2026-09-01', status: 'open', client: 'Acme Pvt Ltd' },
  { id: 'b2', stateCode: 'KA', periodFrom: '2026-09-01', status: 'open', client: 'Birch LLP' },
];

describe('LabourRegistersPage client lock (?client=)', () => {
  it('asks which client on the firm-wide page', () => {
    render(<LabourRegistersPage shellBase="/app/admin" stateCode="KA" engagements={engagements} recent={recent} />);
    expect(screen.getByLabelText('For which client')).toBeInTheDocument();
  });

  it('preselects the client, hides the picker and other clients batches', () => {
    render(<LabourRegistersPage shellBase="/app/admin" stateCode="KA" engagements={engagements} recent={recent} lockedClientId="acme" />);
    expect(screen.queryByLabelText('For which client')).toBeNull();
    expect(screen.queryByText('Birch LLP')).toBeNull();
    expect(screen.getAllByText('Acme Pvt Ltd').length).toBeGreaterThan(0);
  });

  it('ignores a client the person cannot reach', () => {
    render(<LabourRegistersPage shellBase="/app/admin" stateCode="KA" engagements={engagements} lockedClientId="not-mine" />);
    expect(screen.getByLabelText('For which client')).toBeInTheDocument();
  });
});
