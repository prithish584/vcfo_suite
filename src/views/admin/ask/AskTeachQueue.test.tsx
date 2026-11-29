import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

/**
 * The Teach page with specialist playbooks (Phase 4 D3): an agent row names its agent, an agent
 * proposal may be kept for the agent or widened to the firm, and "Rules in use" filters by agent and
 * takes a new rule for the agent picked. `fetch` is stubbed; the page and its queries are real.
 */

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), back: vi.fn() }), usePathname: () => '/app/admin/ask-vcfo/teach' }));
vi.mock('@/components/SEO', () => ({ SEO: () => null }));
vi.mock('@/components/shell/PageTransition', () => ({ PageTransition: ({ children }: { children: ReactNode }) => <>{children}</> }));
vi.mock('@/components/shell/PageBackButton', () => ({ PageBackCluster: ({ children }: { children: ReactNode }) => <div>{children}</div> }));

const { default: AskTeachQueue } = await import('./AskTeachQueue');

const AGENTS = [
  { id: 'gstr-1', name: 'GSTR-1 Agent' },
  { id: 'gstr-3b', name: 'GSTR-3B Agent' },
];
const row = (id: string, status: string, agentId: string | null, text: string) => ({
  id,
  kind: 'rule',
  scope: agentId ? 'agent' : 'firm',
  status,
  enabled: true,
  source: 'agent',
  value: { text },
  companyName: null,
  agentId,
  agentName: AGENTS.find((a) => a.id === agentId)?.name ?? null,
  createdAt: '2026-11-29T10:00:00Z',
});

const calls: Array<{ url: string; method: string; body: unknown }> = [];

beforeEach(() => {
  calls.length = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : null });
      if (init?.method) return new Response(JSON.stringify({ ok: true }), { status: 200 });
      const params = new URL(url, 'http://x').searchParams;
      const status = params.get('status');
      const agent = params.get('agent');
      const rows =
        status === 'proposed'
          ? [row('p1', 'proposed', 'gstr-3b', 'Check the ITC ledger before the 3B.')]
          : [row('a1', 'approved', 'gstr-3b', 'Check the ITC ledger before the 3B.'), row('a2', 'approved', 'gstr-1', 'Match the e-invoices first.')].filter((r) => !agent || r.agentId === agent);
      return new Response(JSON.stringify({ status, agentId: agent, agents: AGENTS, rows }), { status: 200 });
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

const renderPage = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <AskTeachQueue />
    </QueryClientProvider>,
  );

describe('AskTeachQueue specialist playbooks', () => {
  it('names the agent on a proposal and can widen it to the firm', async () => {
    renderPage();
    expect(await screen.findByText('GSTR-3B Agent')).toBeTruthy();
    expect(screen.queryByText('One kind of work')).toBeNull();
    fireEvent.click(screen.getByLabelText(/Use for the whole firm, not only the GSTR-3B Agent/));
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'PATCH')?.body).toMatchObject({ id: 'p1', decision: 'approve', scope: 'firm' }));
  });

  it('keeps an agent proposal for its agent by default', async () => {
    renderPage();
    await screen.findByText('GSTR-3B Agent');
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'PATCH')?.body).toMatchObject({ id: 'p1', scope: 'keep' }));
  });

  it('filters the rules in use by agent and adds a rule to the agent picked', async () => {
    renderPage();
    await screen.findByText('GSTR-3B Agent');
    fireEvent.click(screen.getByRole('tab', { name: 'Rules in use' }));
    expect(await screen.findByText('Match the e-invoices first.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Agent'), { target: { value: 'gstr-3b' } });
    await waitFor(() => expect(screen.queryByText('Match the e-invoices first.')).toBeNull());
    expect(screen.getByText('Check the ITC ledger before the 3B.')).toBeTruthy();
    expect(calls.some((c) => c.url.includes('agent=gstr-3b'))).toBe(true);
    fireEvent.change(screen.getByLabelText('A new rule for the GSTR-3B Agent'), { target: { value: 'File the 3B only after GSTR-2B is out.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add rule' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ agentId: 'gstr-3b', text: 'File the 3B only after GSTR-2B is out.' }));
  });
});
