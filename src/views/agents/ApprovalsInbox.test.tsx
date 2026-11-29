import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import type { ApprovalItem } from '@/lib/approvals';

/** The control room's "Waiting for you" card: the server's inbox plus this browser's Before I fill lists. */

let inbox: { data?: ApprovalItem[]; isLoading: boolean; isError: boolean } = { data: [], isLoading: false, isError: false };
vi.mock('@/hooks/use-approvals-inbox', () => ({ useApprovalsInbox: () => inbox }));
vi.mock('@/context/AppContext', () => ({
  useApp: () => ({ user: { id: 'u1', role: 'manager' }, engagements: [{ id: 'eng-1', slug: 'acme', companyName: 'Acme Pvt Ltd' }] }),
}));
vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));

const { ApprovalsInbox, ApprovalsInboxList } = await import('./ApprovalsInbox');

const NOW = new Date('2026-11-29T10:00:00.000Z').getTime();
const item = (over: Partial<ApprovalItem> = {}): ApprovalItem => ({
  id: 'changeset:cs-1',
  kind: 'changeset',
  title: 'Fill 4 answers from the PAN',
  client: 'Acme Pvt Ltd',
  since: '2026-11-28T09:00:00.000Z',
  due: '2026-12-05T09:00:00.000Z',
  href: '/app/manager/ask?changeset=cs-1',
  actor: { label: 'You', you: true },
  ...over,
});

beforeEach(() => {
  inbox = { data: [], isLoading: false, isError: false };
  window.localStorage.clear();
});

describe('ApprovalsInboxList', () => {
  it('shows each item with its kind, client and one Open link', () => {
    render(
      <ApprovalsInboxList
        now={NOW}
        items={[
          item({ id: 'otp:o1', kind: 'otp', title: 'Type the EVC OTP', due: '2026-11-29T10:08:00.000Z', href: '/app/manager/assist-runs?state=your_turn' }),
          item(),
          item({ id: 'attestation:r1', kind: 'attestation', title: "Record the certifier's checks: SPICe+ Part A", due: null, href: '/app/manager/assist-runs?run=r1', actor: { label: 'A certifier other than Asha', you: false } }),
        ]}
      />,
    );
    const rows = within(screen.getByRole('list', { name: 'Waiting for you' })).getAllByRole('listitem');
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveTextContent('OTP');
    expect(rows[0]).toHaveTextContent('Type the EVC OTP');
    // A request that lapses within the hour is the only coloured text.
    expect(within(rows[0]!).getByText(/^lapses/)).toHaveClass('text-warning');
    expect(within(rows[1]!).getByText(/^lapses/)).not.toHaveClass('text-warning');
    expect(rows[2]).toHaveTextContent('for a certifier other than Asha');
    expect(within(rows[1]!).getByRole('link', { name: /Open/ })).toHaveAttribute('href', '/app/manager/ask?changeset=cs-1');
  });

  it('says so when nothing is waiting, and when the list cannot load', () => {
    const { rerender } = render(<ApprovalsInboxList items={[]} />);
    expect(screen.getByText('Nothing is waiting for you')).toBeInTheDocument();
    rerender(<ApprovalsInboxList items={[]} error />);
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load');
  });
});

describe('ApprovalsInbox', () => {
  it('adds a saved Before I fill list from this browser to the server inbox', () => {
    window.localStorage.setItem('vcfo.card-agent.before-fill.eng-1.spice-a', JSON.stringify({ v: 1, choices: { pan: 'client' }, at: new Date(Date.now() - 3600_000).toISOString() }));
    window.localStorage.setItem('vcfo.card-agent.before-fill.eng-9.spice-a', JSON.stringify({ v: 1, choices: { pan: 'client' }, at: new Date().toISOString() }));
    inbox = { data: [item()], isLoading: false, isError: false };
    render(<ApprovalsInbox runs={[]} />);
    const rows = within(screen.getByRole('list', { name: 'Waiting for you' })).getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    const list = rows.find((r) => r.textContent?.includes('Before I fill'))!;
    expect(list).toHaveTextContent('Acme Pvt Ltd');
    expect(within(list).getByRole('link', { name: /Open/ }).getAttribute('href')).toMatch(/^\/app\/manager\/projects\/acme/);
  });

  it('drops a saved list once that task has run since', () => {
    const at = new Date(Date.now() - 3600_000).toISOString();
    window.localStorage.setItem('vcfo.card-agent.before-fill.eng-1.spice-a', JSON.stringify({ v: 1, choices: { pan: 'client' }, at }));
    render(<ApprovalsInbox runs={[{ engagementId: 'eng-1', taskId: 'spice-a', startedAt: new Date().toISOString() }]} />);
    expect(screen.getByText('Nothing is waiting for you')).toBeInTheDocument();
  });
});
