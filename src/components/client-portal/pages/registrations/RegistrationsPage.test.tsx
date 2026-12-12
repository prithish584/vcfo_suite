import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { buildIncorporationModel, type PortalIncorporationModel } from '@/lib/client-portal/step-model';
import { GST_FIELD } from '@/lib/registrations/gst-tracker';

const TODAY = '2026-12-12';
const go = vi.fn();
let model: PortalIncorporationModel;
let trackers: Record<string, Record<string, string | null>> = {};

vi.mock('../../PortalProvider', () => ({
  usePortal: () => ({
    after: true,
    go,
    tipAt: vi.fn(),
    shell: { team: [{ id: 't1', name: 'Priya Rao', role: 'Project Lead', initials: 'PR', email: 'priya@example.test' }] },
  }),
}));
vi.mock('../../hooks', () => ({ usePortalIncorporation: () => ({ model, engagement: undefined, loading: false }) }));
vi.mock('./parts', async (orig) => ({
  ...(await orig<typeof import('./parts')>()),
  useRegCredentials: () => ({ data: undefined, isError: false, isLoading: false }),
  useClientRegistrationFacts: () => ({ facts: null, isError: false }),
  useRegTrackers: () => trackers,
}));

const { RegistrationsList } = await import('./RegistrationsPage');

/** The registration phase with the given step kinds; the rest stay upcoming. */
function withKinds(kinds: Record<string, 'done' | 'you' | 'prog' | 'with' | 'up'>): PortalIncorporationModel {
  const m = buildIncorporationModel({}, null, TODAY);
  const phase = m.phases.find((p) => p.no === 4)!;
  phase.steps = phase.steps.map((s) => ({ ...s, kind: kinds[s.id] ?? 'up', late: false }));
  return m;
}

const nameOf = (id: string) => buildIncorporationModel({}, null, TODAY).phases.find((p) => p.no === 4)!.steps.find((s) => s.id === id)!.title;

describe('Client Registrations page', () => {
  beforeEach(() => {
    window.localStorage.clear();
    trackers = {};
    model = withKinds({ 'reg-1': 'you', 'reg-3': 'done', 'reg-4': 'with' });
  });

  it('shows the cards that need the client first, with the one thing to do and its button', () => {
    render(<RegistrationsList />);
    const needs = screen.getByRole('list', { name: 'Needs you' });
    expect(within(needs).getByText(nameOf('reg-1'))).toBeInTheDocument();
    expect(within(needs).getByText('We need something from you')).toBeInTheDocument();
    expect(within(needs).getByRole('button', { name: 'Upload' })).toBeInTheDocument();
    expect(within(needs).getAllByText('Priya Rao').length).toBeGreaterThan(0);
    expect(within(needs).queryByText(nameOf('reg-3'))).toBeNull();
  });

  it('starts every group closed and remembers the open ones', () => {
    const first = render(<RegistrationsList />);
    const approved = screen.getByRole('button', { name: /^Approved/ });
    expect(approved).toHaveAttribute('aria-expanded', 'false');
    for (const b of screen.getAllByRole('button', { expanded: false })) expect(b).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText(nameOf('reg-3'))).toBeNull();
    act(() => fireEvent.click(approved));
    expect(screen.getByText(nameOf('reg-3'))).toBeInTheDocument();
    first.unmount();
    render(<RegistrationsList />);
    expect(screen.getByRole('button', { name: /^Approved/ })).toHaveAttribute('aria-expanded', 'true');
  });

  it('uses the client words only, never Granted or Registered', () => {
    window.localStorage.setItem('vcfo:remember:portal-registrations:open', JSON.stringify({ approved: true, 'in-progress': true, 'not-started': true }));
    const { container } = render(<RegistrationsList />);
    expect(container.textContent).not.toMatch(/Granted|Registered\b/);
    expect(screen.getByRole('img', { name: 'Approved' })).toBeInTheDocument();
    expect(screen.getAllByRole('img', { name: 'In progress' }).length).toBeGreaterThan(0);
  });

  it('shows a GST query as an action card with the reply-by date', () => {
    trackers = { 'reg-4': { [GST_FIELD.arn]: 'AA2712260001', [GST_FIELD.outcome]: 'resubmission', [GST_FIELD.revisedDate]: '2026-12-20' } };
    render(<RegistrationsList />);
    const needs = screen.getByRole('list', { name: 'Needs you' });
    const card = within(needs).getByText(nameOf('reg-4')).closest('article')!;
    expect(within(card).getAllByText('Department query').length).toBeGreaterThan(0);
    expect(card.textContent).toContain('ARN AA2712260001');
    expect(within(card).getByRole('button', { name: 'Open' })).toBeInTheDocument();
  });
});
