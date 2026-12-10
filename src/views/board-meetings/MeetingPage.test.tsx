import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

/**
 * A meeting opened inside one client's record (`scope.lockedClient`) must belong to that client.
 * A stale or edited `?meeting=` link to another company's meeting shows the empty state, not the
 * other company's meeting.
 */

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => '/app/admin/projects/acme',
}));
const meeting = { id: 'm1', engagementId: 'birch', company: { name: 'Birch LLP' } };
vi.mock('@/hooks/use-board-meetings', () => ({
  MeetingApiError: class extends Error {},
  useMeeting: () => ({ isLoading: false, isError: false, data: meeting }),
}));
// The meeting body is not under test here.
vi.mock('./DocumentsTabs', () => ({ MomTab: () => null, ResolutionsTab: () => null }));
vi.mock('./NoticeTab', () => ({ NoticeTab: () => null }));
vi.mock('./RepliesTab', () => ({ RepliesTab: () => null }));

const { MeetingPage } = await import('./MeetingPage');

const lockedTo = (id: string) => ({ audience: 'staff' as const, lockedClient: { id, name: 'Acme Pvt Ltd' }, engagements: [], preIncorporationIds: new Set<string>() });

describe('MeetingPage locked to one client', () => {
  it("shows the not-in-this-client state for another company's meeting", () => {
    render(<MeetingPage basePath="/app/admin/compliances" meetingId="m1" scope={lockedTo('acme')} />);
    expect(screen.getByText('This meeting is not in this client')).toBeInTheDocument();
    expect(screen.queryByText('Birch LLP')).toBeNull();
    expect(screen.queryByRole('link')).toBeNull();
  });
});
