import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/hooks/use-board-meetings', () => ({
  useCreateMeeting: () => ({ mutate: vi.fn(), isPending: false }),
  useMeetings: () => ({ data: [] }),
  useDirectors: () => ({
    data: [
      { id: 'd1', name: 'Asha Rao', din: '01234567', appointedOn: '2026-01-01', ceasedOn: null },
      { id: 'd2', name: 'Ravi Kumar', din: null, appointedOn: '2026-01-01', ceasedOn: null },
    ],
    isLoading: false,
  }),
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

  it('asks who was present, what was passed and for the signed minutes when the meeting already happened', () => {
    render(<NewMeetingDialog open onOpenChange={vi.fn()} companies={companies} basePath="/app/admin/compliances" />);
    const date = document.querySelector('input[type="date"]') as HTMLInputElement;
    fireEvent.change(date, { target: { value: '2026-06-01' } });
    fireEvent.click(screen.getByRole('checkbox', { name: /This meeting already happened/ }));
    expect(screen.getByText('Directors present')).toBeInTheDocument();
    expect(screen.getByText('Asha Rao')).toBeInTheDocument();
    expect(screen.getByText('First auditor appointed')).toBeInTheDocument();
    expect(screen.getByText('Signed minutes (PDF, optional)')).toBeInTheDocument();
    expect(screen.getAllByText(/No email goes to any director/).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Record meeting' })).toBeDisabled();
  });
});
