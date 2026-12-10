import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/hooks/use-board-meetings', () => ({
  useCreateMeeting: () => ({ mutate: vi.fn(), isPending: false }),
  useMeetings: () => ({ data: [] }),
}));

const { NewMeetingDialog } = await import('./NewMeetingDialog');

const companies = [
  { id: 'acme', name: 'Acme Pvt Ltd' },
  { id: 'birch', name: 'Birch LLP' },
];

describe('NewMeetingDialog', () => {
  it('asks which company on a firm-wide page', () => {
    render(<NewMeetingDialog open onOpenChange={vi.fn()} companies={companies} basePath="/app/admin/compliances" />);
    expect(screen.getByText('Company')).toBeInTheDocument();
  });

  it('does not ask for a company inside one client record', () => {
    render(
      <NewMeetingDialog
        open
        onOpenChange={vi.fn()}
        companies={[companies[0]!]}
        lockedClient={{ id: 'acme', name: 'Acme Pvt Ltd' }}
        basePath="/app/admin/compliances"
      />,
    );
    expect(screen.queryByText('Company')).toBeNull();
    expect(screen.queryByText('Birch LLP')).toBeNull();
  });
});
