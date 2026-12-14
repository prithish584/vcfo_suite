import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Engagement } from '@/data/engagements';
import type { FilingRow } from '@/lib/compliance/filings';

/**
 * Render checks for the new staff screens: the obligations list bands real
 * register rows by filing, and the registrations list reads the roster's step
 * state. Data hooks are stubbed; the views and their pure logic are real.
 */

const replace = vi.fn();
const push = vi.fn();
let search = new URLSearchParams();
let pathname = '/app/manager/compliances/obligations';
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace, push }),
  useSearchParams: () => search,
  usePathname: () => pathname,
}));
vi.mock('@/components/SEO', () => ({ SEO: () => null }));
vi.mock('@/hooks/use-statutory-calendar', () => ({
  useStatutoryCalendar: () => ({ data: { calendar: { deadlines: [] }, canImport: false, importableYears: [], years: [] } }),
  useStatutoryCalendarImport: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock('@/hooks/use-expiries', () => ({
  useExpiries: () => ({ data: [], isPending: false }),
  useMarkRenewed: () => ({ mutate: vi.fn(), isPending: false, isError: false }),
}));
vi.mock('@/components/shell/PageTransition', () => ({ PageTransition: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock('@/components/ask/WhatsThisButton', () => ({ WhatsThisButton: () => null }));

const appState = {
  user: { id: 'u-manager', role: 'manager' },
  getStateForEngagement: (e: Engagement) =>
    e.id === 'acme' ? { 'reg-4': { status: 'completed', completedOn: '2026-10-10' }, 'reg-1': { status: 'awaiting-client' } } : {},
  internOptions: [],
  teamMembers: [],
  refreshEngagementChecklist: vi.fn(),
};
vi.mock('@/context/AppContext', () => ({ useApp: () => appState }));

function row(patch: Partial<FilingRow> & { id: string }): FilingRow {
  return {
    engagementId: 'acme',
    companyName: 'Acme Pvt Ltd',
    compliance: 'GST',
    particular: 'GSTR-3B',
    authority: 'GST',
    frequency: 'monthly',
    dueDate: '2099-10-20',
    filedOn: null,
    periodLabel: 'Sep 2099',
    fyLabel: 'FY 2099-00',
    rawStatus: 'upcoming',
    obligationId: 'gst-3b',
    windowFrom: null,
    windowTo: null,
    ...patch,
  };
}

const register = {
  rows: [
    row({ id: 'a', filedOn: '2099-10-11' }),
    row({ id: 'b', engagementId: 'birch', companyName: 'Birch LLP' }),
    row({ id: 'c', obligationId: 'tds', particular: 'TDS payment', compliance: 'Income Tax', dueDate: '2099-11-07' }),
  ],
  details: new Map(),
  fyStartYear: 2099,
  isPending: false,
  isError: false,
};
vi.mock('@/views/compliances/use-register', () => ({
  useRegister: () => register,
  useMayWriteFilings: () => false,
}));

vi.mock('@/hooks/use-filings', () => ({
  useFilings: () => ({ data: { rows: register.rows, companies: [] }, isPending: false, isError: false }),
  filingsQueryOptions: (o: { fyStartYear?: number }) => ({ queryKey: ['filings', 'scope', o.fyStartYear] }),
}));
vi.mock('@/components/client-portal/pages/compliances/api', () => ({
  useCompFilings: () => ({ data: { rows: [] } }),
  compFilingsQueryOptions: (fy: number) => ({ queryKey: ['client-compliances', fy] }),
  useEngagementParam: () => '',
  useReminder: () => ({ set: { mutate: vi.fn(), isPending: false }, clear: { mutate: vi.fn(), isPending: false } }),
}));
// The slim registration facts read (G-05, G-06): a number typed on the workbook and an
// expiry 10 days out for Acme's GST registration.
const soon = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
vi.mock('@/hooks/use-registration-facts', () => ({
  useRegistrationFacts: () => ({
    data: {
      acme: {
        'reg-4': {
          stepId: 'reg-4',
          rowKey: 'gst',
          number: '29ABCDE1234F1Z5',
          registeredOn: null,
          certificate: null,
          issuedOn: null,
          expiresOn: soon,
          renewEveryMonths: null,
        },
      },
    },
  }),
  useSetRegistrationDates: () => ({ mutateAsync: vi.fn(), isPending: false }),
  openRegistrationCertificate: vi.fn(),
}));
// Non-statutory tasks as GET /api/compliances/tasks returns them (COMPLIANCE-API.md section 2).
function taskRow(patch: Record<string, unknown> & { id: string }) {
  return {
    engagementId: 'acme',
    companyName: 'Acme Pvt Ltd',
    activityId: 'ACT-004',
    activityName: 'MIS report',
    name: 'MIS report',
    periodLabel: 'Oct 2099',
    title: 'MIS report · Oct 2099',
    startDate: '2099-10-12',
    dueDate: '2099-10-20',
    urgency: 'High',
    urgencyBars: 3,
    visibility: 'both',
    stage: 'in-progress',
    stageLabel: 'In progress',
    word: 'In progress',
    hidden: false,
    week: 'Later',
    daysToStart: -2,
    daysToDue: 6,
    owner: { id: 'lead-1', name: 'Bharath Rao' },
    reviewer: { id: 'u-manager', name: 'Pranay' },
    repeats: 'monthly',
    remindBefore: 5,
    checklist: { done: 1, total: 3 },
    attachmentCount: 0,
    deliverable: null,
    completedAt: null,
    createdBy: { id: 'u-manager', name: 'Pranay' },
    createdAt: '2099-10-01T00:00:00Z',
    ...patch,
  };
}
const tasksData = {
  tasks: [
    taskRow({ id: 't1' }),
    taskRow({ id: 't2', engagementId: 'birch', companyName: 'Birch LLP', title: 'Board pack', name: 'Board pack', visibility: 'firm', urgency: 'Critical', stage: 'completed', word: 'Done', week: 'Done' }),
    taskRow({ id: 't3', title: 'Hidden one', stage: 'not-applicable', hidden: true }),
  ],
  today: '2099-10-16',
};
const taskQueries: unknown[] = [];
vi.mock('@/views/compliances/tasks/api', async (orig) => ({
  ...(await orig<typeof import('@/views/compliances/tasks/api')>()),
  useTasks: (q: { done?: boolean; engagementId?: string }) => {
    taskQueries.push(q);
    const mine = q.engagementId ? tasksData.tasks.filter((t) => t.engagementId === q.engagementId) : tasksData.tasks;
    const tasks = q.done === undefined ? mine : mine.filter((t) => (t.stage === 'completed') === q.done);
    return { data: { ...tasksData, tasks }, isPending: false, isError: false };
  },
  useActivities: () => ({ data: [] }),
  useTaskDefaults: () => ({ data: undefined }),
  useCreateTask: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useMoveTaskDates: () => ({ mutate: vi.fn(), isPending: false }),
}));

// The card robots on the Registrations boxes (MASTER-PLAN screen 2): the GST box has one.
vi.mock('@/hooks/use-card-agent', async () => {
  const { findSubAgent } = await import('@/lib/assist-agents/catalog');
  const { toCardAgentInfo } = await import('@/lib/card-agents/card-agents');
  return {
    useCardAgent: () => undefined,
    useCardAgentStepLevels: () => ({
      data: {
        'reg-4': [toCardAgentInfo(findSubAgent('gst-reg-01')!, 'prepare')],
        // Not built yet: the box hides it instead of a greyed "Coming" robot.
        'reg-1': [toCardAgentInfo(findSubAgent('pf-registration')!, 'coming')],
      },
    }),
  };
});

vi.mock('@tanstack/react-query', async (orig) => ({
  ...(await orig<typeof import('@tanstack/react-query')>()),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
  // Other years load only for a range across years (the dashboard's From / To, a list range): none here.
  useQueries: (o: { combine?: (r: unknown[]) => unknown }) => (o.combine ? o.combine([]) : []),
}));

function engagement(id: string, name: string): Engagement {
  return {
    id,
    clientId: `c-${id}`,
    companyName: name,
    companyType: 'domestic',
    internId: 'lead-1',
    adminId: 'admin',
    createdAt: '2026-01-05',
    stage: 'Post-Incorporation',
    health: 'on-track',
    incorporationDate: '2026-06-01',
  } as Engagement;
}

const scope = {
  audience: 'staff' as const,
  engagements: [engagement('acme', 'Acme Pvt Ltd'), engagement('birch', 'Birch LLP')],
  preIncorporationIds: new Set<string>(),
};

const { ObligationsView } = await import('@/views/compliances/ObligationsView');
const { RegistrationsView } = await import('@/views/compliances/RegistrationsView');
const { FilingsView } = await import('@/views/compliances/FilingsView');
const { ComplianceCalendarView } = await import('@/views/compliances/ComplianceCalendarView');

/** Grouped lists start with every band closed; open them so the rows show. */
function openBands(grid: HTMLElement) {
  for (const band of within(grid).queryAllByRole('button', { expanded: false })) {
    if (band.closest('tbody')) act(() => band.click());
  }
}

describe('ObligationsView', () => {
  it('bands each obligation with its filed count and lists the clients under it', () => {
    search = new URLSearchParams();
    render(<ObligationsView basePath="/app/manager/compliances" scope={scope} />);
    const grid = screen.getByRole('region', { name: 'Compliances' });
    openBands(grid);
    expect(within(grid).getByText('1 of 2 filed')).toBeInTheDocument();
    // The band name carries the glossary card on its leading form code, so the text is split.
    expect(grid).toHaveTextContent('TDS payment');
    expect(within(grid).getByText('Birch LLP', { selector: 'span' })).toBeInTheDocument();
    const link = within(grid).getAllByRole('link').find((a) => a.textContent?.includes('Birch LLP'));
    // S-2: the row opens the statutory detail page of that client's period.
    expect(link?.getAttribute('href')).toBe('/app/manager/compliances/obligations/gst-3b/b');
  });

  it('switches between statutory and non-statutory with counts (S-1, S-3, S-8)', () => {
    search = new URLSearchParams();
    render(<ObligationsView basePath="/app/manager/compliances" scope={scope} />);
    // Counts: 3 statutory client rows, 2 visible tasks (the not-applicable one is hidden).
    expect(screen.getByRole('tab', { name: /Statutory\s*3/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: /Non-statutory\s*2/ })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /All\s*5/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /New task/ })).toBeInTheDocument();

    act(() => screen.getByRole('tab', { name: /Non-statutory/ }).click());
    expect(replace).toHaveBeenLastCalledWith('/app/manager/compliances/obligations?cat=ns', { scroll: false });
  });

  it('lists tasks by end week with urgency, visibility and the task link', () => {
    search = new URLSearchParams('cat=ns');
    render(<ObligationsView basePath="/app/manager/compliances" scope={scope} />);
    const grid = screen.getByRole('region', { name: 'Compliances' });
    openBands(grid);
    expect(within(grid).getByText('Later')).toBeInTheDocument();
    expect(within(grid).getByText('Critical')).toBeInTheDocument();
    expect(within(grid).getByText('Firm')).toBeInTheDocument();
    expect(within(grid).queryByText('Hidden one')).toBeNull();
    const link = within(grid).getAllByRole('link').find((a) => a.textContent?.includes('MIS report'));
    expect(link?.getAttribute('href')).toBe('/app/manager/compliances/obligations/tasks/t1');
    // S-8: the strip counts tasks only; one done task. The strip now sits in the grid's own bar.
    const done = screen.getAllByRole('button', { name: /^Done\s*1$/ });
    expect(done).toHaveLength(1);
    expect(grid.contains(done[0]!)).toBe(true);
  });

  it('hides New task from a lead (S-4)', () => {
    search = new URLSearchParams('cat=ns');
    appState.user = { id: 'lead-1', role: 'intern' };
    render(<ObligationsView basePath="/app/lead/compliances" scope={scope} />);
    expect(screen.queryByRole('button', { name: /New task/ })).toBeNull();
    appState.user = { id: 'u-manager', role: 'manager' };
  });

  it('offers New meeting only on the ROC / MCA line (owner, Dec 2026)', () => {
    appState.user = { id: 'lead-1', role: 'intern' };
    for (const q of ['', 'line=gst', 'line=roc&cat=ns']) {
      search = new URLSearchParams(q);
      const { unmount } = render(<ObligationsView basePath="/app/lead/compliances" scope={scope} />);
      expect(screen.queryByRole('button', { name: /New meeting/ })).toBeNull();
      unmount();
    }
    search = new URLSearchParams('line=roc');
    render(<ObligationsView basePath="/app/lead/compliances" scope={scope} />);
    expect(screen.getByRole('button', { name: /New meeting/ })).toBeInTheDocument();
    appState.user = { id: 'u-manager', role: 'manager' };
  });

  it('gives a manager a plain New task button off the ROC / MCA line, with no Meeting choice', () => {
    search = new URLSearchParams('line=gst');
    render(<ObligationsView basePath="/app/manager/compliances" scope={scope} />);
    const button = screen.getByRole('button', { name: /New task/ });
    expect(button).not.toHaveAttribute('aria-haspopup');
  });

  it('drops the Lead column for a lead: every row is theirs', () => {
    search = new URLSearchParams();
    const { unmount } = render(<ObligationsView basePath="/app/manager/compliances" scope={scope} />);
    expect(screen.getAllByRole('columnheader').some((h) => h.textContent === 'Lead')).toBe(true);
    unmount();
    appState.user = { id: 'u-lead', role: 'intern' };
    render(<ObligationsView basePath="/app/lead/compliances" scope={scope} />);
    expect(screen.getAllByRole('columnheader').some((h) => h.textContent === 'Lead')).toBe(false);
    appState.user = { id: 'u-manager', role: 'manager' };
  });

  it('filters the list from the number strip', () => {
    search = new URLSearchParams('state=done');
    render(<ObligationsView basePath="/app/manager/compliances" scope={scope} />);
    const grid = screen.getAllByRole('region', { name: 'Compliances' }).at(-1)!;
    openBands(grid);
    expect(within(grid).queryByText('Birch LLP', { selector: 'span' })).toBeNull();
    expect(within(grid).getByText('Acme Pvt Ltd', { selector: 'span' })).toBeInTheDocument();
  });
});

describe('RegistrationsView', () => {
  it('lists registration steps per client with the six words', () => {
    search = new URLSearchParams('company=acme&view=list');
    render(<RegistrationsView shellBase="/app/manager" scope={scope} />);
    const grid = screen.getByRole('region', { name: 'Registrations' });
    openBands(grid);
    const gst = within(grid).getAllByRole('link').find((a) => a.textContent?.includes('GST Registration'));
    expect(gst?.getAttribute('href')).toBe(`/app/manager/registrations/${encodeURIComponent('acme~reg-4')}`);
    expect(within(grid).getAllByRole('img', { name: 'Done' }).length).toBeGreaterThan(0);
    expect(within(grid).getAllByText('Waiting').length).toBeGreaterThan(0);
  });

  it('shows the stored number and the renewal from the slim facts read', () => {
    search = new URLSearchParams('company=acme&view=list');
    render(<RegistrationsView shellBase="/app/manager" scope={scope} />);
    const grid = screen.getByRole('region', { name: 'Registrations' });
    openBands(grid);
    expect(within(grid).getByText('29ABCDE1234F1Z5')).toBeInTheDocument();
  });

  it('opens firm-wide on the list, with who-acts tabs in place of the strip and side cards', () => {
    search = new URLSearchParams('company=acme');
    render(<RegistrationsView shellBase="/app/manager" scope={scope} />);
    expect(screen.getByRole('tab', { name: 'List' })).toHaveAttribute('aria-selected', 'true');
    const who = screen.getByRole('tablist', { name: 'Who acts next' });
    expect(within(who).getAllByRole('tab').map((t) => t.textContent?.replace(/\d+$/, ''))).toEqual([
      'All',
      'Waiting on client',
      'With SBC',
      'With authority',
      'Done',
      'Renewals',
    ]);
    expect(screen.queryByRole('heading', { name: 'Renewals and expiry' })).toBeNull();
    expect(screen.getByText('Sorted by what needs action first')).toBeInTheDocument();
  });

  it('shows a renewal from the slim facts read on the Renewals tab', () => {
    search = new URLSearchParams('company=acme&state=renewals');
    render(<RegistrationsView shellBase="/app/manager" scope={scope} />);
    const grid = screen.getByRole('region', { name: 'Registrations' });
    openBands(grid);
    expect(within(grid).getAllByRole('link').some((a) => a.textContent?.includes('GST Registration'))).toBe(true);
    expect(within(grid).queryAllByRole('link').some((a) => a.textContent?.includes('PF Registration'))).toBe(false);
  });

  it('opens an old Waiting link on the Waiting on client tab', () => {
    search = new URLSearchParams('company=acme&state=waiting');
    render(<RegistrationsView shellBase="/app/manager" scope={scope} />);
    expect(screen.getByRole('tab', { name: /^Waiting on client/ })).toHaveAttribute('aria-selected', 'true');
  });

  it('keeps the boxes: GST keeps its tracker, other registrations ask for the portal login', () => {
    search = new URLSearchParams('company=acme&view=boxes');
    render(<RegistrationsView shellBase="/app/manager" scope={scope} />);
    expect(screen.getByRole('tab', { name: 'Boxes' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('button', { name: /GST Registration/ })).toHaveTextContent('GST AgentPrepares data');
    const pf = screen.getByRole('button', { name: /PF Registration/ });
    expect(pf).not.toHaveTextContent('Coming');
    expect(pf).not.toHaveTextContent('PF Agent');
    act(() => screen.getByRole('button', { name: /GST Registration/ }).click());
    const gstDialog = screen.getByRole('dialog');
    expect(within(gstDialog).getByRole('link', { name: /Acme/ }).getAttribute('href')).toBe(
      `/app/manager/registrations/${encodeURIComponent('acme~reg-4')}`,
    );
    expect(within(gstDialog).queryByLabelText('Password')).toBeNull();
  });

  it('keeps filter state in memory when embedded in the client record', () => {
    search = new URLSearchParams();
    replace.mockClear();
    render(<RegistrationsView shellBase="/app/manager" scope={{ ...scope, engagements: [scope.engagements[0]!] }} embedded />);
    act(() => screen.getByRole('tab', { name: 'Grid' }).click());
    expect(replace).not.toHaveBeenCalled();
    expect(screen.getByRole('tab', { name: 'Grid' })).toHaveAttribute('aria-selected', 'true');
  });
});

describe('RegistrationsView by role', () => {
  afterEach(() => {
    appState.user = { id: 'u-manager', role: 'manager' };
    window.localStorage.clear();
  });

  it('gives a manager the Labour Registers link in their own shell', () => {
    search = new URLSearchParams('company=acme&view=boxes');
    render(<RegistrationsView shellBase="/app/manager" scope={scope} />);
    expect(screen.getByRole('link', { name: /Labour Registers/ }).getAttribute('href')).toBe('/app/manager/labour-registers');
  });

  it('shows the one status sign in the grid, not word chips (P26)', () => {
    search = new URLSearchParams('view=grid');
    render(<RegistrationsView shellBase="/app/manager" scope={scope} />);
    const done = screen.getAllByRole('link').find((a) => a.getAttribute('aria-label') === 'Acme Pvt Ltd · GST Registration · Done');
    expect(done && within(done).getByRole('img', { name: 'Done' })).toBeTruthy();
  });

  it('brings the last view back on a bare visit (P27)', () => {
    window.localStorage.setItem('vcfo:remember:registrations:params', JSON.stringify({ view: 'grid', state: '' }));
    search = new URLSearchParams();
    replace.mockClear();
    render(<RegistrationsView shellBase="/app/manager" scope={scope} />);
    expect(replace).toHaveBeenCalledWith('/app/manager/registrations?view=grid', { scroll: false });
  });

  it('lists for a lead only the registrations that are theirs or shared', () => {
    const coLed = { ...scope.engagements[0]!, leadIds: ['lead-2'] };
    const state = appState.getStateForEngagement;
    appState.getStateForEngagement = ((e: Engagement) => (e.id === 'acme' ? { 'reg-4': { status: 'completed', assigneeId: 'lead-2' } } : {})) as unknown as typeof state;
    appState.user = { id: 'u-lead', role: 'intern', internId: 'lead-1' } as typeof appState.user;
    try {
      search = new URLSearchParams('company=acme&view=list');
      render(<RegistrationsView shellBase="/app/lead" scope={{ ...scope, engagements: [coLed] }} />);
      const grid = screen.getByRole('region', { name: 'Registrations' });
      openBands(grid);
      expect(within(grid).queryAllByRole('link').some((a) => a.textContent?.includes('GST Registration'))).toBe(false);
      expect(within(grid).queryAllByRole('link').some((a) => a.textContent?.includes('PF Registration'))).toBe(true);
    } finally {
      appState.getStateForEngagement = state;
    }
  });
});

/**
 * LOCKED TO ONE CLIENT: inside a client's record the shared views get `scope.lockedClient`. They
 * must never show a client picker, client column or client list, and every link stays on the
 * record page (`?tab=…&item=…`). The same views on the firm-wide pages keep their client list.
 */
describe('views locked to one client (inside the client record)', () => {
  const acme = scope.engagements[0]!;
  const locked = { ...scope, lockedClient: { id: 'acme', name: 'Acme Pvt Ltd' }, engagements: [acme] };
  const lockedPreInc = { ...locked, preIncorporationIds: new Set(['acme']) };
  const RECORD = '/app/admin/projects/acme';
  const clientPickers = () => screen.queryAllByRole('combobox', { name: /^(client|company)$/i });

  function lock() {
    pathname = RECORD;
    push.mockClear();
  }
  function unlock() {
    pathname = '/app/manager/compliances/obligations';
  }

  it('Registrations boxes: GST opens its own tracker straight away, with no client list', () => {
    lock();
    search = new URLSearchParams();
    render(<RegistrationsView shellBase="/app/admin" scope={locked} embedded />);
    act(() => screen.getByRole('button', { name: /GST Registration/ }).click());
    expect(push).toHaveBeenCalledWith(`${RECORD}?tab=registrations&item=${encodeURIComponent('acme~reg-4')}`);
    expect(screen.queryByRole('dialog')).toBeNull();
    unlock();
  });

  it('Registrations boxes: LUT opens its own tracker straight away', () => {
    lock();
    render(<RegistrationsView shellBase="/app/admin" scope={locked} embedded />);
    const lut = screen.getByRole('button', { name: /LUT/ });
    act(() => lut.click());
    expect(push).toHaveBeenCalledTimes(1);
    expect(push.mock.calls[0]![0]).toBe(`${RECORD}?tab=registrations&item=${encodeURIComponent('acme~reg-5')}`);
    expect(screen.queryByRole('dialog')).toBeNull();
    unlock();
  });

  it('Registrations boxes: another registration asks for its login with no client name or picker', () => {
    lock();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <RegistrationsView shellBase="/app/admin" scope={locked} embedded />
      </QueryClientProvider>,
    );
    const box = screen.getAllByRole('button').find((b) => /Labour|Shops|MSME|Udyam|PF|ESI|IEC|Professional/i.test(b.textContent ?? '') && !/GST|LUT/.test(b.textContent ?? ''));
    expect(box).toBeDefined();
    act(() => box!.click());
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).queryByText('Acme Pvt Ltd')).toBeNull();
    expect(within(dialog).queryByRole('combobox')).toBeNull();
    unlock();
  });

  it('Registrations: a company that is not yet incorporated still shows no client picker, and keeps its boxes', () => {
    lock();
    render(<RegistrationsView shellBase="/app/admin" scope={lockedPreInc} embedded />);
    expect(clientPickers()).toHaveLength(0);
    expect(screen.queryByRole('button', { name: 'Clear' })).toBeNull();
    expect(screen.getByRole('button', { name: /GST Registration/ })).toBeInTheDocument();
    unlock();
  });

  it('Registrations list and grid: no client column or name, links stay in the record', () => {
    lock();
    search = new URLSearchParams();
    const { unmount } = render(<RegistrationsView shellBase="/app/admin" scope={locked} embedded />);
    act(() => screen.getByRole('tab', { name: 'List' }).click());
    openBands(document.body);
    // Embedded, the list has no title, so it has no region name; the whole view is checked.
    expect(screen.queryByText('Acme Pvt Ltd')).toBeNull();
    const gst = screen.getAllByRole('link').find((a) => a.textContent?.includes('GST Registration'));
    expect(gst?.getAttribute('href')).toBe(`${RECORD}?tab=registrations&item=${encodeURIComponent('acme~reg-4')}`);
    for (const a of screen.getAllByRole('link')) expect(a.getAttribute('href') ?? '').not.toMatch(/\/registrations\//);
    // The Documents buttons do not name the client either (no aria-label or title with it).
    const docButtons = screen.getAllByRole('button', { name: /^Documents of / });
    expect(docButtons.length).toBeGreaterThan(0);
    for (const b of docButtons) expect(b.getAttribute('aria-label') ?? '').not.toMatch(/Acme/);

    act(() => screen.getByRole('tab', { name: 'Grid' }).click());
    expect(screen.queryByRole('columnheader', { name: 'Client' })).toBeNull();
    expect(screen.queryByText('Registrations by client')).toBeNull();
    expect(clientPickers()).toHaveLength(0);
    unmount();
    unlock();
  });

  it('Obligations: no picker or client names, a filing and a task open inside the record', () => {
    lock();
    search = new URLSearchParams();
    render(<ObligationsView basePath="/app/admin/compliances" scope={locked} embedded />);
    openBands(document.body);
    expect(clientPickers()).toHaveLength(0);
    // Embedded, the list has no title and so no region name; the whole view is checked.
    expect(screen.queryByText(/Acme Pvt Ltd|Birch LLP/)).toBeNull();
    const hrefs = screen.getAllByRole('link').map((a) => a.getAttribute('href'));
    expect(hrefs).toContain(`${RECORD}?tab=compliances&item=gst-3b~a`);
    // In-app links stay in the record; the ↗ official portal links go to the government sites.
    for (const href of hrefs.filter((h) => h?.startsWith('/'))) expect(href).toMatch(/^\/app\/admin\/projects\/acme\?tab=compliances/);
    // Embedded, the category is kept in memory, not in the URL.
    act(() => screen.getByRole('tab', { name: /Non-statutory/ }).click());
    openBands(document.body);
    expect(screen.queryByText(/Acme Pvt Ltd|Birch LLP/)).toBeNull();
    const task = screen.getAllByRole('link').find((a) => a.textContent?.includes('MIS report'));
    expect(task?.getAttribute('href')).toBe(`${RECORD}?tab=compliances&task=t1`);
    unlock();
  });

  it('Obligations: a meeting row opens the meeting in place, inside the record', () => {
    lock();
    search = new URLSearchParams();
    const meeting = taskRow({ id: 't9', title: 'Board meeting BM-1', boardMeetingId: 'm1' });
    tasksData.tasks.push(meeting);
    try {
      render(<ObligationsView basePath="/app/admin/compliances" scope={locked} embedded />);
      act(() => screen.getByRole('tab', { name: /Non-statutory/ }).click());
      openBands(document.body);
      const row = screen.getAllByRole('link').find((a) => a.textContent?.includes('Board meeting BM-1'));
      expect(row?.getAttribute('href')).toBe(`${RECORD}?tab=compliances&meeting=m1`);
      for (const a of screen.getAllByRole('link')) expect(a.getAttribute('href') ?? '').not.toMatch(/\/meetings\//);
    } finally {
      tasksData.tasks.pop();
      unlock();
    }
  });

  it('Registrations: the Labour Registers tile stays and opens the page with this client chosen', () => {
    lock();
    render(<RegistrationsView shellBase="/app/admin" scope={locked} embedded />);
    expect(screen.getByRole('link', { name: /Labour Registers/ }).getAttribute('href')).toBe('/app/admin/labour-registers?client=acme');
    unlock();
  });

  it('Obligations: the rails show no client names either', () => {
    lock();
    search = new URLSearchParams();
    render(<ObligationsView basePath="/app/admin/compliances" scope={locked} embedded />);
    for (const title of ['Due in the next 15 days', 'Waiting on client', 'Filed recently']) {
      const card = screen.getByRole('heading', { name: title }).closest('section')!;
      expect(within(card).queryByText(/Acme Pvt Ltd|Birch LLP/)).toBeNull();
      for (const a of within(card).queryAllByRole('link')) expect(a.getAttribute('href') ?? '').toMatch(/\?tab=compliances/);
    }
    unlock();
  });

  it('Calendar: no client names, filing and task links stay inside the record, and no Filings button beside the Filings tab', () => {
    lock();
    search = new URLSearchParams('date=2099-10-20');
    const meeting = taskRow({ id: 't9', title: 'Board meeting BM-1', boardMeetingId: 'm1', dueDate: '2099-10-25' });
    tasksData.tasks.push(meeting);
    try {
      render(<ComplianceCalendarView basePath="/app/admin/compliances" scope={locked} embedded />);
      expect(clientPickers()).toHaveLength(0);
      expect(document.body.textContent ?? '').not.toMatch(/Acme Pvt Ltd|Birch LLP/);
      const hrefs = screen.getAllByRole('link', { hidden: true }).map((a) => a.getAttribute('href') ?? '');
      expect(hrefs).toContain(`${RECORD}?tab=compliances&item=gst-3b~a`);
      expect(hrefs).toContain(`${RECORD}?tab=compliances&task=t1`);
      expect(hrefs).toContain(`${RECORD}?tab=compliances&meeting=m1`);
      // The record's own Filings tab is the way to the filings; the calendar adds no second one.
      expect(hrefs).not.toContain(`${RECORD}?tab=filings`);
      expect(screen.queryByRole('link', { name: 'Filings' })).toBeNull();
      for (const href of hrefs.filter((h) => h.startsWith('/'))) expect(href).toMatch(/^\/app\/admin\/projects\/acme\?tab=/);
    } finally {
      tasksData.tasks.pop();
      unlock();
    }
  });

  it('firm-wide pages keep their client list and links to the client pages', () => {
    search = new URLSearchParams();
    const { unmount } = render(<ObligationsView basePath="/app/manager/compliances" scope={scope} />);
    expect(clientPickers()).toHaveLength(1);
    unmount();

    search = new URLSearchParams('view=boxes');
    const regs = render(<RegistrationsView shellBase="/app/manager" scope={scope} />);
    expect(clientPickers()).toHaveLength(1);
    act(() => screen.getByRole('button', { name: /GST Registration/ }).click());
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('link', { name: /Acme/ }).getAttribute('href')).toBe(`/app/manager/registrations/${encodeURIComponent('acme~reg-4')}`);
    expect(push).not.toHaveBeenCalled();
    regs.unmount();
  });

  it('firm-wide Registrations with one company in scope still hides nothing it should keep', () => {
    // Not locked: a roster of one is only a roster of one, so the page keeps its own behaviour.
    search = new URLSearchParams('view=list');
    render(<RegistrationsView shellBase="/app/manager" scope={{ ...scope, engagements: [acme] }} />);
    const list = screen.getByRole('region', { name: 'Registrations' });
    openBands(list);
    expect(within(list).getAllByText('Acme Pvt Ltd').length).toBeGreaterThan(0);
  });
});

async function openExportMenu() {
  await act(async () => {
    fireEvent.keyDown(screen.getByRole('button', { name: /Export/ }), { key: 'Enter' });
  });
}

describe('FilingsView and ComplianceCalendarView', () => {
  it('draws the register month in a T1 grid with the six words on All filings', () => {
    search = new URLSearchParams('period=2099-10&fy=2099&tab=all&cat=statutory');
    render(<FilingsView basePath="/app/manager/compliances" scope={scope} />);
    const grid = screen.getByRole('region', { name: 'Filings' });
    expect(within(grid).getAllByText('GSTR-3B').length).toBe(2);
    expect(within(grid).getByRole('img', { name: 'Filed' })).toBeInTheDocument();
    expect(within(grid).getByRole('img', { name: 'Upcoming' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Export/ })).toBeEnabled();
  });

  it('shows the Date Range menu in place of the cadence tabs, and its arrows step the range', () => {
    replace.mockClear();
    search = new URLSearchParams('period=2099-10&fy=2099&tab=all');
    render(<FilingsView basePath="/app/manager/compliances" scope={scope} />);
    // An older ?period= link opens that month as a custom range.
    expect(screen.getByRole('button', { name: /^Date range: Custom, 1 Oct – 31 Oct 2099/ })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: /^Quarterly/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Full year' })).toBeNull();
    act(() => screen.getByRole('button', { name: 'Previous range' }).click());
    const url = String(replace.mock.calls.at(-1)?.[0]);
    expect(url).toContain('range=custom');
    expect(url).toContain('from=2099-09-01');
    expect(url).toContain('to=2099-09-30');
    expect(url).not.toMatch(/period=|fy=/);
  });

  it('opens the Export menu with the Excel report, the PDF report and the raw CSV', async () => {
    search = new URLSearchParams('period=2099-10&fy=2099&tab=filing&cat=statutory');
    render(<FilingsView basePath="/app/manager/compliances" scope={scope} />);
    await openExportMenu();
    expect(await screen.findByRole('menuitem', { name: /Excel report/ })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /PDF report/ })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /CSV \(raw data\)/ })).toBeInTheDocument();
  });

  it('asks the export route for the chosen format with the rows on screen', async () => {
    search = new URLSearchParams('period=2099-10&fy=2099&tab=filing&cat=statutory');
    const fetchMock = vi.fn().mockResolvedValue(new Response('x', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
    render(<FilingsView basePath="/app/manager/compliances" scope={scope} />);
    await openExportMenu();
    fireEvent.click(await screen.findByRole('menuitem', { name: /PDF report/ }));
    // The PDF opens in a preview first; the preview asks the route for the file.
    expect(await screen.findByRole('dialog', { name: /Filing Status Report/ })).toBeInTheDocument();
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    const call = fetchMock.mock.calls.find((c) => String(c[0]).startsWith('/api/compliances/filings/export'));
    expect(String(call?.[0])).toContain('format=pdf');
    const body = JSON.parse(String((call?.[1] as RequestInit).body));
    expect(body.rows.length).toBeGreaterThan(0);
    expect(body.filters.join(' ')).toContain('Period');
    vi.unstubAllGlobals();
  });

  it('groups the month by filing with the client rows, the KPI tiles and the six regulators', () => {
    search = new URLSearchParams('period=2099-10&fy=2099&tab=filing&cat=statutory');
    render(<FilingsView basePath="/app/manager/compliances" scope={scope} />);
    expect(screen.getByRole('tab', { name: /By filing/ })).toHaveAttribute('aria-selected', 'true');
    const grid = screen.getByRole('region', { name: 'Filings' });
    expect(within(grid).getByText('1 of 2 filed')).toBeInTheDocument();
    // Every band starts closed: the client rows show only once it is opened.
    expect(within(grid).queryByText('Acme Pvt Ltd')).toBeNull();
    openBands(grid);
    expect(within(grid).getByText('Acme Pvt Ltd')).toBeInTheDocument();
    expect(within(grid).getByText('Birch LLP')).toBeInTheDocument();
    // No "Open" button: the whole row opens the filing's record.
    expect(within(grid).queryByRole('link', { name: /^Open: / })).toBeNull();
    act(() => within(grid).getByText('Acme Pvt Ltd').closest('tr')!.click());
    expect(push).toHaveBeenLastCalledWith('/app/manager/compliances/obligations/gst-3b/a');
    // The period is far ahead, so every number is 0 and the KPI strip is not drawn (P19).
    expect(screen.queryByRole('group', { name: 'Filter by state' })).toBeNull();
    const regulators = screen.getByRole('heading', { name: 'By act' }).closest('section')!;
    expect(within(regulators).getByRole('button', { name: /^GST: 1 of 2 filed/ })).toBeInTheDocument();
    expect(within(regulators).getByRole('button', { name: /^Labour: 0 of 0 filed/ })).toBeInTheDocument();
  });

  it('shows one row per filing, with no band and no filed bar, when one client is in view (P21)', () => {
    search = new URLSearchParams('period=2099-10&fy=2099&tab=filing&cat=statutory&company=acme');
    render(<FilingsView basePath="/app/manager/compliances" scope={scope} />);
    const grid = screen.getByRole('region', { name: 'Filings' });
    expect(within(grid).queryByText(/\d of \d filed/)).toBeNull();
    expect(within(grid).queryByRole('button', { expanded: false })).toBeNull();
    expect(within(grid).getAllByText('GSTR-3B').length).toBeGreaterThan(0);
    expect(within(grid).queryByText('Birch LLP')).toBeNull();
  });

  it('adds done tasks with their deliverable under the All filter (F-1 to F-3)', () => {
    tasksData.tasks[1] = { ...tasksData.tasks[1]!, deliverable: { id: 'f1', fileName: 'board-pack.pdf' } } as (typeof tasksData.tasks)[number];
    search = new URLSearchParams('period=2099-10&fy=2099&tab=all');
    render(<FilingsView basePath="/app/manager/compliances" scope={scope} />);
    expect(taskQueries.some((q) => (q as { done?: boolean }).done === true)).toBe(true);
    // October: three filings (a, b, c is in November) and one done task.
    expect(screen.getByRole('tab', { name: /^All\s*3$/ })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: /^Non-statutory\s*1$/ })).toBeInTheDocument();
    const grid = screen.getByRole('region', { name: 'Filings' });
    const link = within(grid).getByRole('link', { name: 'Board pack' });
    expect(link.getAttribute('href')).toBe('/app/manager/compliances/obligations/tasks/t2');
    expect(within(grid).getByRole('button', { name: 'Open board-pack.pdf' })).toBeInTheDocument();
    const regulators = screen.getByRole('heading', { name: 'By act' }).closest('section')!;
    expect(within(regulators).getByText('Internal')).toBeInTheDocument();

    act(() => screen.getByRole('tab', { name: /^Non-statutory/ }).click());
    expect(replace).toHaveBeenLastCalledWith(expect.stringContaining('cat=non-statutory'), { scroll: false });
  });

  it('narrows the list to a regulator from the filter chip in the URL', () => {
    search = new URLSearchParams('period=2099-10&fy=2099&tab=all&area=it');
    render(<FilingsView basePath="/app/manager/compliances" scope={scope} />);
    const grid = screen.getByRole('region', { name: 'Filings' });
    expect(within(grid).queryByText('GSTR-3B')).toBeNull();
    expect(screen.getByRole('button', { name: 'Remove Act filter' })).toBeInTheDocument();
  });

  it('plots the month with day tags and the coming-up rail', () => {
    search = new URLSearchParams('date=2099-10-20');
    render(<ComplianceCalendarView basePath="/app/manager/compliances" scope={scope} />);
    // The GSTR-3B filing falls on 20 Oct; the two tasks (MIS report, Board pack) carry a day tag too.
    const text = document.body.textContent ?? '';
    expect(text).toContain('GSTR-3B');
    expect(text).toContain('MIS report');
    expect(text).toContain('Board pack');
    const coming = screen.getByRole('region', { name: 'Coming up', hidden: true });
    expect(within(coming).getByText('TDS payment')).toBeInTheDocument();
    expect(within(coming).getByText('MIS report · Oct 2099')).toBeInTheDocument();
  });
});

describe('FilingsView Dashboard tab', () => {
  it('opens on the Dashboard: five KPI tiles, the three compliance panels and Needs attention', () => {
    search = new URLSearchParams('fy=2099');
    render(<FilingsView basePath="/app/manager/compliances" scope={scope} />);
    expect(screen.getByRole('tab', { name: /Dashboard/ })).toHaveAttribute('aria-selected', 'true');
    for (const label of ['Due this month', 'Filed', 'Due in 7 days', 'Overdue', 'On time']) expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    for (const title of ['Monthly Compliances', 'Quarterly Compliances', 'Annual Compliances']) expect(screen.getByRole('region', { name: title })).toBeInTheDocument();
    expect(screen.getByText('Needs attention')).toBeInTheDocument();
    // The list and its rail belong to the other tabs.
    expect(screen.queryByRole('region', { name: 'Filings' })).toBeNull();
  });

  it('opens the By filing list from its tab', () => {
    search = new URLSearchParams('fy=2099');
    render(<FilingsView basePath="/app/manager/compliances" scope={scope} />);
    act(() => screen.getByRole('tab', { name: /By filing/ }).click());
    expect(replace).toHaveBeenLastCalledWith(expect.stringContaining('tab=filing'), { scroll: false });
  });
});

describe('FilingsView Matrix tab (clients × compliances)', () => {
  it('shows the matrix for staff without the period controls, and a cell opens its forms', () => {
    // Rows in the current IST month, so "This month" holds them whatever day the test runs.
    const ist = new Date(Date.now() + 330 * 60_000);
    const ym = ist.toISOString().slice(0, 7);
    const saved = register.rows;
    register.rows = [
      row({ id: 'm1', dueDate: `${ym}-01`, filedOn: `${ym}-01` }),
      row({ id: 'm2', obligationId: 'tds', particular: 'TDS Payment', compliance: 'Income Tax', authority: 'IT', dueDate: `${ym}-01` }),
      row({ id: 'm3', engagementId: 'birch', companyName: 'Birch LLP', dueDate: `${ym}-01`, filedOn: `${ym}-01` }),
    ];
    try {
      search = new URLSearchParams('tab=matrix');
      render(<FilingsView basePath="/app/manager/compliances" scope={scope} />);
      expect(screen.getByRole('tab', { name: 'Matrix' })).toHaveAttribute('aria-selected', 'true');
      expect(screen.getByText(/^Clients × compliances · /)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Previous range' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Remove Status filter' })).toBeNull();
      expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['Client', 'GST', 'TDS']);
      fireEvent.click(screen.getByRole('button', { name: 'Acme · TDS · overdue' }));
      const pop = screen.getByRole('dialog', { name: 'Acme · TDS' });
      expect(within(pop).getByRole('link').getAttribute('href')).toBe('/app/manager/compliances/obligations/tds/m2');
    } finally {
      register.rows = saved;
    }
  });

  it('opens the matrix on the current year, clearing the period, the tile and the status', () => {
    replace.mockClear();
    search = new URLSearchParams('period=2099-10&fy=2099&kpi=late&status=overdue');
    render(<FilingsView basePath="/app/manager/compliances" scope={scope} />);
    act(() => screen.getByRole('tab', { name: 'Matrix' }).click());
    const url = String(replace.mock.calls.at(-1)?.[0]);
    expect(url).toContain('tab=matrix');
    expect(url).not.toMatch(/fy=|period=|kpi=|status=/);
  });

  it('has no Matrix tab for a client audience', () => {
    search = new URLSearchParams('tab=matrix&period=2099-10&fy=2099');
    render(<FilingsView basePath="/app/client/compliances" scope={{ ...scope, audience: 'client' as const }} />);
    expect(screen.queryByRole('tab', { name: 'Matrix' })).toBeNull();
    expect(screen.getByRole('tab', { name: /By filing/ })).toHaveAttribute('aria-selected', 'true');
  });
});

describe('FilingsView remembers the period and filters (P27)', () => {
  it('restores the saved Date Range and regulator when the page opens with no params, and lets URL params win', () => {
    window.localStorage.setItem(
      'vcfo:remember:filings:params',
      JSON.stringify({ range: 'this_quarter', from: '', to: '', area: 'gst', status: '', lead: '' }),
    );
    replace.mockClear();
    search = new URLSearchParams('');
    render(<FilingsView basePath="/app/manager/compliances" scope={scope} />);
    expect(replace).toHaveBeenCalledWith(expect.stringContaining('range=this_quarter'), expect.anything());
    expect(replace).toHaveBeenCalledWith(expect.stringContaining('area=gst'), expect.anything());
  });

  it('opens the matching range for a cadence saved before the Date Range', () => {
    window.localStorage.setItem('vcfo:remember:filings:params', JSON.stringify({ cadence: 'quarterly', area: '', status: '', lead: '' }));
    replace.mockClear();
    search = new URLSearchParams('');
    render(<FilingsView basePath="/app/manager/compliances" scope={scope} />);
    expect(replace).toHaveBeenCalledWith(expect.stringContaining('range=this_quarter'), expect.anything());
  });

  it('does not restore when the URL has its own params', () => {
    window.localStorage.setItem('vcfo:remember:filings:params', JSON.stringify({ cadence: 'annual', area: '', status: '', lead: '' }));
    replace.mockClear();
    search = new URLSearchParams('period=2099-10&fy=2099');
    render(<FilingsView basePath="/app/manager/compliances" scope={scope} />);
    expect(replace).not.toHaveBeenCalled();
  });
});
