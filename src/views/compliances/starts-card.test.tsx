import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

/**
 * "What it starts" on a registration: on the firm-wide page each obligation opens the firm-wide
 * obligation page; inside a client's record (`hrefOf`) it stays inside that record.
 */

vi.mock('@/components/compliances/use-compliance-records', () => ({
  useComplianceStarts: () => ({
    data: { byStep: { 'reg-4': { startsOn: null, starts: [{ id: 'gst-3b', name: 'GSTR-3B', freqLabel: 'Monthly', authorityName: 'GST' }] } } },
  }),
  useInputsAction: () => ({}),
  useSubjectInputs: () => ({}),
}));

const { StartsCard } = await import('@/views/compliances/input-cards');

describe('StartsCard', () => {
  it('links to the firm-wide obligation page with the company when not locked', () => {
    render(<StartsCard engagementId="acme" stepId="reg-4" obligationsBase="/app/admin/compliances/obligations" />);
    expect(screen.getByRole('link', { name: /GSTR-3B/ }).getAttribute('href')).toBe('/app/admin/compliances/obligations/gst-3b?company=acme');
  });

  it('keeps the link inside the client record when locked', () => {
    render(
      <StartsCard
        engagementId="acme"
        stepId="reg-4"
        obligationsBase="/app/admin/compliances/obligations"
        hrefOf={() => '/app/admin/projects/acme?tab=compliances'}
      />,
    );
    expect(screen.getByRole('link', { name: /GSTR-3B/ }).getAttribute('href')).toBe('/app/admin/projects/acme?tab=compliances');
  });
});
