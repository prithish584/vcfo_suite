import { act, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Engagement } from '@/data/engagements';

/** The client record's tab row has a Calendar tab after Filings (the Obligations tab is now called Compliances), and it opens that client's calendar. */

let query = 'tab=calendar';
const replace = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace, push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(query),
  usePathname: () => '/app/admin/projects/bonterra',
}));
vi.mock('@/context/AppContext', () => ({ useApp: () => ({ getStateForEngagement: () => ({}) }) }));
vi.mock('@/components/notes/use-engagement-notes', () => ({ useEngagementNotes: () => ({ data: [] }) }));
vi.mock('@/components/notes/EngagementNotesPanel', () => ({ EngagementNotesPanel: () => null }));
vi.mock('@/views/client-record/RecordDocuments', () => ({ useRecordDocuments: () => ({ data: [] }), RecordDocumentsPanel: () => null }));
vi.mock('@/views/compliances/use-register', () => ({ useRegister: () => ({ rows: [] }) }));
vi.mock('@/views/compliances/registration-rows', () => ({ registrationRows: () => [] }));
const listProps = vi.fn();
vi.mock('@/views/compliances/RegistrationsView', () => ({
  RegistrationsView: (props: unknown) => {
    listProps(props);
    return <div data-testid="registrations-list" />;
  },
}));
vi.mock('@/views/compliances/ObligationsView', () => ({
  ObligationsView: (props: unknown) => {
    listProps(props);
    return <div data-testid="compliances-list" />;
  },
}));
vi.mock('@/views/compliances/RegistrationView', () => ({
  RegistrationView: ({ recordKey, scope }: { recordKey: string; scope: { lockedClient?: unknown } }) => (
    <div data-testid="registration" data-key={recordKey} data-locked={String(Boolean(scope.lockedClient))} />
  ),
}));
vi.mock('@/views/compliances/StatDetailView', () => ({
  StatDetailView: ({ obligationId, instanceId }: { obligationId: string; instanceId: string }) => <div data-testid="stat" data-key={`${obligationId}~${instanceId}`} />,
}));
vi.mock('@/views/board-meetings/MeetingPage', () => ({ MeetingPage: ({ meetingId }: { meetingId: string }) => <div data-testid="meeting" data-key={meetingId} /> }));
vi.mock('@/views/compliances/TaskDetailView', () => ({ TaskDetailView: ({ taskId }: { taskId: string }) => <div data-testid="task" data-key={taskId} /> }));
vi.mock('@/views/board-meetings/DirectorsPanel', () => ({ DirectorsPanel: () => null }));
vi.mock('@/components/client-portal/pages/team', () => ({ StaffClientTeam: () => null }));
vi.mock('@/components/client-portal/pages/compliances', () => ({ StaffClientFilings: () => null }));
const calendarProps = vi.fn();
vi.mock('@/views/compliances/ComplianceCalendarView', () => ({
  ComplianceCalendarView: (props: unknown) => {
    calendarProps(props);
    return <div data-testid="calendar" />;
  },
}));
vi.mock('@/views/compliances/compliance-scope', () => ({
  RECORD_ITEM_PARAMS: ['item', 'task', 'meeting', 'mtab'],
  lockedClientOf: (e: Engagement) => ({ id: e.id, name: e.companyName }),
  preIncorporationIdsOf: (engagements: Engagement[]) => new Set(engagements.map((e) => e.id)),
}));

const { RecordTabBar, RecordTabPanel, useRecordTab } = await import('./RecordTabs');

const bonterra = { id: 'bonterra', companyName: 'Bonterra Private Limited' } as Engagement;

describe('RecordTabs Calendar', () => {
  it('lists Calendar right after Filings, and ?tab=calendar opens it', () => {
    function Bar() {
      const [tab, setTab] = useRecordTab();
      return <RecordTabBar engagement={bonterra} value={tab} onChange={setTab} />;
    }
    render(<Bar />);
    const labels = screen.getAllByRole('tab').map((tab) => tab.textContent?.replace(/\d+/g, '').trim());
    expect(labels.indexOf('Calendar')).toBe(labels.indexOf('Filings') + 1);
    expect(screen.getByRole('tab', { name: /Calendar/ })).toHaveAttribute('aria-selected', 'true');
  });

  it('renders the compliance calendar scoped to this one client, embedded', () => {
    render(<RecordTabPanel tab="calendar" engagement={bonterra} shellBase="/app/admin" />);
    expect(screen.getByTestId('calendar')).toBeInTheDocument();
    const props = calendarProps.mock.calls.at(-1)![0] as { basePath: string; embedded: boolean; scope: { engagements: Engagement[]; preIncorporationIds: Set<string> } };
    expect(props.basePath).toBe('/app/admin/compliances');
    expect(props.embedded).toBe(true);
    expect(props.scope.engagements.map((e) => e.id)).toEqual(['bonterra']);
    // Not incorporated yet: the calendar shows its "Compliance begins after incorporation" notice.
    expect(props.scope.preIncorporationIds.has('bonterra')).toBe(true);
  });
});

describe('RecordTabs locked client', () => {
  type ListProps = { scope: { lockedClient?: { id: string; name: string } }; embedded: boolean };

  it('locks the Registrations and Calendar views to this client; Compliances lists the planned filings before COI', () => {
    // Every client in this file's scope mock is not yet incorporated, so Compliances shows the plan.
    query = 'tab=compliances';
    const planned = render(<RecordTabPanel tab="compliances" engagement={bonterra} shellBase="/app/admin" />);
    expect(screen.getByText(/Compliances start at incorporation/)).toBeInTheDocument();
    planned.unmount();
    for (const tab of ['registrations', 'calendar'] as const) {
      query = `tab=${tab}`;
      listProps.mockClear();
      calendarProps.mockClear();
      const { unmount } = render(<RecordTabPanel tab={tab} engagement={bonterra} shellBase="/app/admin" />);
      const props = (tab === 'calendar' ? calendarProps : listProps).mock.calls.at(-1)![0] as ListProps;
      expect(props.scope.lockedClient).toEqual({ id: 'bonterra', name: 'Bonterra Private Limited' });
      expect(props.embedded).toBe(true);
      unmount();
    }
  });

  it('opens one registration in place from ?item=, locked to the client', () => {
    query = 'tab=registrations&item=bonterra~reg-4';
    render(<RecordTabPanel tab="registrations" engagement={bonterra} shellBase="/app/admin" />);
    expect(screen.getByTestId('registration')).toHaveAttribute('data-key', 'bonterra~reg-4');
    expect(screen.getByTestId('registration')).toHaveAttribute('data-locked', 'true');
    expect(screen.getByRole('button', { name: /All registrations of Bonterra/ })).toBeInTheDocument();
    expect(screen.queryByTestId('registrations-list')).toBeNull();
  });

  it('opens one filing or one task in place on the Compliances tab', () => {
    query = 'tab=compliances&item=gst-3b~i1';
    const filing = render(<RecordTabPanel tab="compliances" engagement={bonterra} shellBase="/app/admin" />);
    expect(screen.getByTestId('stat')).toHaveAttribute('data-key', 'gst-3b~i1');
    filing.unmount();
    query = 'tab=compliances&task=t1';
    render(<RecordTabPanel tab="compliances" engagement={bonterra} shellBase="/app/admin" />);
    expect(screen.getByTestId('task')).toHaveAttribute('data-key', 't1');
  });

  it('opens one meeting in place from ?meeting=, with a way back', () => {
    query = 'tab=compliances&meeting=m1';
    render(<RecordTabPanel tab="compliances" engagement={bonterra} shellBase="/app/admin" />);
    expect(screen.getByTestId('meeting')).toHaveAttribute('data-key', 'm1');
    expect(screen.getByRole('button', { name: /All compliances of Bonterra/ })).toBeInTheDocument();
  });
});

describe('RecordTabs switching tabs', () => {
  it('clears every open item (item, task, meeting, mtab) when another tab is picked', () => {
    query = 'tab=compliances&meeting=m1&mtab=minutes&task=t1&item=gst-3b~i1&keep=1';
    replace.mockClear();
    function Bar() {
      const [tab, setTab] = useRecordTab();
      return <RecordTabBar engagement={bonterra} value={tab} onChange={setTab} />;
    }
    render(<Bar />);
    act(() => screen.getByRole('tab', { name: /Calendar/ }).click());
    const url = String(replace.mock.calls.at(-1)![0]);
    expect(url).toBe('/app/admin/projects/bonterra?tab=calendar&keep=1');
  });

  it('the way back from an open item clears every item parameter too', () => {
    query = 'tab=compliances&meeting=m1&mtab=minutes';
    replace.mockClear();
    render(<RecordTabPanel tab="compliances" engagement={bonterra} shellBase="/app/admin" />);
    act(() => screen.getByRole('button', { name: /All compliances of Bonterra/ }).click());
    expect(String(replace.mock.calls.at(-1)![0])).toBe('/app/admin/projects/bonterra?tab=compliances');
  });
});
