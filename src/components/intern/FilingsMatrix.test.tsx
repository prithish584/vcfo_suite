import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { FilingsMatrix } from '@/components/intern/FilingsMatrix';
import type { ComplianceFiling } from '@/data/compliance';
import type { Engagement } from '@/data/engagements';

const NOW = new Date('2026-12-12T06:00:00Z');

function filing(id: string, engagementId: string, form: string, due: string, status: ComplianceFiling['status']): ComplianceFiling {
  return { id, engagementId, filing: form, authority: 'GST', frequency: 'monthly', nextDue: due, ownerId: 'u1', status, penaltyRisk: 'low' };
}

const engagements = [
  { id: 'e1', companyName: 'Ember Foods Private Limited' },
  { id: 'e2', companyName: 'Kaveri Foods Private Limited' },
] as unknown as Engagement[];

const filings = [
  filing('f1', 'e1', 'GSTR-1', '2026-12-11', 'filed'),
  filing('f2', 'e1', 'GSTR-3B', '2026-12-20', 'upcoming'),
  filing('f3', 'e2', 'GSTR-1', '2026-12-11', 'upcoming'),
  filing('f4', 'e2', 'Form MGT-7', '2026-12-15', 'upcoming'),
];

describe('FilingsMatrix', () => {
  it('draws one row per client and one cell per form, with the shared legend', () => {
    render(<FilingsMatrix filings={filings} engagements={engagements} now={NOW} />);
    expect(screen.getByText('Clients × filings · December')).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'MGT-7' })).toBeInTheDocument();
    expect(screen.getByTitle('GSTR-1 · filed')).toHaveTextContent('✓');
    expect(screen.getByTitle('GSTR-1 · overdue')).toHaveTextContent('!');
    expect(screen.getByTitle('Form MGT-7 · due 15')).toHaveClass('bg-warning-soft');
    expect(screen.getByTitle('GSTR-3B · due 20')).toHaveClass('bg-surface-sunken');
    expect(screen.getByTitle('GSTR-3B · not applicable')).toHaveClass('border-line');
    expect(screen.getByText('1–2 of 2')).toBeInTheDocument();
    expect(screen.getByText('Not applicable')).toBeInTheDocument();
  });
});
