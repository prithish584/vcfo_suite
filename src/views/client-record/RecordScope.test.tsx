import { fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Engagement } from '@/data/engagements';
import type { ClientScopeState, ScopeItemRow } from '@/db/repositories/client-scope';
import type { ObligationProfileViewRow } from '@/db/repositories/engagement-obligations';

/** The Scope tab splits into sub-tabs and shows each item as a small card with its switch (owner request 14 Dec 2026). */

let query = 'tab=scope';
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(query),
  usePathname: () => '/app/admin/projects/webpt',
}));
vi.mock('@/context/AppContext', () => ({
  useApp: () => ({ engagements: [{ id: 'webpt', companyName: 'WebPT' }, { id: 'acu', companyName: 'Acumatica' }] }),
}));
vi.mock('@/views/client-record/RecordQuestionnaire', () => ({ RecordQuestionnaire: () => <div data-testid="questionnaire" /> }));

const item = (over: Partial<ScopeItemRow>): ScopeItemRow => ({
  id: 'x',
  name: 'X',
  detail: null,
  on: true,
  offFrom: null,
  note: null,
  updatedAt: null,
  updatedByName: null,
  suggestion: null,
  linked: [],
  ...over,
});
const compliance = (over: Partial<ObligationProfileViewRow>): ObligationProfileViewRow =>
  ({
    obligationId: 'c',
    particular: 'C',
    complianceArea: 'GST',
    frequency: 'Monthly',
    applicabilityNote: null,
    optIn: false,
    defaultOn: true,
    mode: null,
    source: null,
    note: null,
    params: {},
    paramFields: {},
    effectiveOn: true,
    offFrom: null,
    supersededBy: [],
    ...over,
  }) as ObligationProfileViewRow;

const state: ClientScopeState = {
  engagementId: 'webpt',
  canEdit: true,
  canRequest: false,
  registrations: [
    item({ id: 'reg-gst', name: 'GST', suggestion: { suggest: 'on', reason: 'Has turnover' } as never }),
    item({ id: 'reg-msme', name: 'MSME', on: false, offFrom: '2026-12-01', note: 'Not an MSME' }),
  ],
  compliances: [
    compliance({ obligationId: 'gstr1', particular: 'GSTR-1' }),
    compliance({ obligationId: 'tds', particular: 'TDS return', complianceArea: 'Income tax', frequency: 'Quarterly' }),
  ],
  services: [item({ id: 'svc-books', name: 'Books', detail: 'Accounting' })],
  history: [],
};

vi.mock('@/lib/projects/engagements-db', () => ({ apiFetch: vi.fn(async () => state) }));

const { RecordScope } = await import('./RecordScope');

function renderScope() {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RecordScope engagement={{ id: 'webpt', companyName: 'WebPT' } as Engagement} />
    </QueryClientProvider>,
  );
}

describe('RecordScope sub-tabs and cards', () => {
  beforeEach(() => {
    query = 'tab=scope';
  });

  it('opens on Registrations with one small card per registration, and keeps the copy picker', async () => {
    renderScope();
    const tab = await screen.findByRole('tab', { name: /Registrations/ });
    expect(tab).toHaveAttribute('aria-selected', 'true');
    expect(tab.textContent).toContain('1/2');
    expect(screen.getByRole('tab', { name: /Compliances/ })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Services/ })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: /Questionnaire/ })).toBeInTheDocument();
    expect(screen.getByLabelText('Client to copy from')).toBeInTheDocument();

    const cards = screen.getAllByRole('listitem');
    expect(cards).toHaveLength(2);
    expect(within(cards[0]).getByText('Suggested on')).toBeInTheDocument();
    expect(within(cards[0]).getByRole('switch', { name: 'GST applies' })).toBeInTheDocument();
    expect(within(cards[1]).getByText(/Off from Dec 2026 · Not an MSME/)).toBeInTheDocument();
    expect(screen.queryByTestId('questionnaire')).toBeNull();
  });

  it('groups compliance cards by area and shows services on their own sub-tab', async () => {
    renderScope();
    fireEvent.click(await screen.findByRole('tab', { name: /Compliances/ }));
    expect(screen.getByText('GST · 1')).toBeInTheDocument();
    expect(screen.getByText('Income tax · 1')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'TDS return applies' })).toBeInTheDocument();
    expect(screen.queryByRole('switch', { name: 'GST applies' })).toBeNull();

    fireEvent.click(screen.getByRole('tab', { name: /Services/ }));
    expect(screen.getByRole('switch', { name: 'Books applies' })).toBeInTheDocument();
    expect(screen.getByText('Accounting')).toBeInTheDocument();
  });

  it('opens the Questionnaire sub-tab for a link to one question', async () => {
    query = 'tab=scope&q=turnover';
    renderScope();
    expect(await screen.findByTestId('questionnaire')).toBeInTheDocument();
    expect(await screen.findByRole('tab', { name: /Questionnaire/ })).toHaveAttribute('aria-selected', 'true');
  });
});
