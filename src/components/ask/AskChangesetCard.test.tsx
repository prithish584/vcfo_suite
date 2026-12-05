import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ChangesetGroupView, ChangesetRowView, ChangesetView } from '@/lib/ask/changeset/view-types';

const fetchChangeset = vi.fn();
const decideChangeset = vi.fn();
const editChangesetRow = vi.fn();
const undoChangeset = vi.fn();
const startFill = vi.fn();
const dispatchFillStart = vi.fn();
vi.mock('@/hooks/ask/ask-api', () => ({
  startFill: (...a: unknown[]) => startFill(...a),
  fetchChangeset: (...a: unknown[]) => fetchChangeset(...a),
  decideChangeset: (...a: unknown[]) => decideChangeset(...a),
  editChangesetRow: (...a: unknown[]) => editChangesetRow(...a),
  undoChangeset: (...a: unknown[]) => undoChangeset(...a),
}));

vi.mock('./fill/fill-mode', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./fill/fill-mode')>()),
  dispatchFillStart: (...a: unknown[]) => dispatchFillStart(...a),
}));

const { AskChangesetCard } = await import('./AskChangesetCard');
const { AskContext } = await import('./ask-context');

function row(id: string, patch: Partial<ChangesetRowView> = {}): ChangesetRowView {
  return {
    id,
    // A plain card by default; the fill card tests give their rows a step.
    stepId: null,
    stepTitle: 'Directors',
    label: `Field ${id}`,
    displayOld: '',
    displayNew: `Value ${id}`,
    sensitive: false,
    source: 'Your message',
    checks: [{ rule: 'format', ok: true }],
    status: 'proposed',
    heldReason: null,
    error: null,
    canDecide: true,
    canAccept: true,
    needsLook: false,
    editable: true,
    inputType: 'text',
    groupKey: 'values',
    groupTitle: 'Checklist values',
    groupKind: 'values',
    sourceFile: null,
    ...patch,
  };
}

function group(key: string, title: string, rows: ChangesetRowView[], counts = { ready: rows.length, held: 0, applied: 0 }): ChangesetGroupView {
  return { key, title, kind: rows[0]!.groupKind, rowIds: rows.map((r) => r.id), counts };
}

function card(rows: ChangesetRowView[], groups: ChangesetGroupView[], patch: Partial<ChangesetView> = {}): ChangesetView {
  return {
    id: 'cs-1',
    title: 'Acme: 3 files, 2 values',
    tier: 'T2',
    recipients: [],
    companyName: 'Acme',
    engagementId: 'e1',
    status: 'proposed',
    contentHash: 'hash-1',
    expiresAt: '2026-12-01T00:00:00.000Z',
    canUndo: false,
    rows,
    groups,
    ...patch,
  };
}

function show(view: ChangesetView) {
  fetchChangeset.mockResolvedValue(view);
  decideChangeset.mockResolvedValue(view);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <AskChangesetCard changesetId={view.id} />
    </QueryClientProvider>,
  );
}

beforeEach(() => vi.clearAllMocks());

describe('AskChangesetCard', () => {
  it('asks the panel to poll the agent run again once its card is decided', async () => {
    const rows = [row('a')];
    const view = card(rows, [group('values', 'Checklist values', rows)]);
    fetchChangeset.mockResolvedValue(view);
    decideChangeset.mockResolvedValue({ ...view, status: 'rejected', agentRunId: 'run-1' });
    const resumeRun = vi.fn();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <AskContext.Provider value={{ resumeRun } as never}>
          <AskChangesetCard changesetId={view.id} />
        </AskContext.Provider>
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(resumeRun).toHaveBeenCalledWith('run-1'));
  });

  it('does not touch the run poll for a card no agent run is waiting on', async () => {
    const rows = [row('a')];
    const view = card(rows, [group('values', 'Checklist values', rows)]);
    fetchChangeset.mockResolvedValue(view);
    decideChangeset.mockResolvedValue({ ...view, status: 'rejected' });
    const resumeRun = vi.fn();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <AskContext.Provider value={{ resumeRun } as never}>
          <AskChangesetCard changesetId={view.id} />
        </AskContext.Provider>
      </QueryClientProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(decideChangeset).toHaveBeenCalled());
    expect(resumeRun).not.toHaveBeenCalled();
  });

  it('shows a small single-destination card as a plain list with Accept, Edit, Save and Discard', async () => {
    const rows = [row('a'), row('b')];
    show(card(rows, [group('values', 'Checklist values', rows)]));
    expect(await screen.findAllByTestId('changeset-row')).toHaveLength(2);
    expect(screen.queryByTestId('changeset-group')).not.toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Edit' })).toHaveLength(2);
    fireEvent.click(screen.getAllByRole('button', { name: 'Accept' })[0]!);
    fireEvent.click(screen.getByRole('button', { name: 'Save accepted (1)' }));
    await waitFor(() => expect(decideChangeset).toHaveBeenCalledWith('cs-1', { contentHash: 'hash-1', accept: ['a'] }));
    expect(screen.getByRole('button', { name: 'Discard' })).toBeInTheDocument();
  });

  it('names the T3 recipients', async () => {
    const rows = [row('a')];
    show(card(rows, [group('values', 'Checklist values', rows)], { tier: 'T3', recipients: [{ name: 'Asha', email: 'asha@acme.test' }] }));
    expect(await screen.findByTestId('changeset-recipients')).toHaveTextContent('Goes to Asha <asha@acme.test> once you accept.');
  });

  it('splits a mixed card into sections with counts and accepts the clear rows of one section only', async () => {
    const values = [row('v1'), row('v2', { needsLook: true })];
    const labour = [
      row('l1', { groupKey: 'labour:KA', groupTitle: 'Labour register · Karnataka · Aug 2026', groupKind: 'labour', label: 'pay.xlsx', sourceFile: 'pay.xlsx', editable: false }),
      row('l2', { groupKey: 'labour:KA', groupTitle: 'Labour register · Karnataka · Aug 2026', groupKind: 'labour', label: 'att.xlsx', sourceFile: 'att.xlsx', editable: false }),
      row('l3', { groupKey: 'labour:KA', groupTitle: 'Labour register · Karnataka · Aug 2026', groupKind: 'labour', label: 'ot.xlsx', sourceFile: 'ot.xlsx', editable: false, heldReason: 'Closed month', canAccept: false }),
    ];
    show(card([...values, ...labour], [group('values', 'Checklist values', values), group('labour:KA', 'Labour register · Karnataka · Aug 2026', labour, { ready: 2, held: 1, applied: 0 })]));
    const section = await screen.findByRole('region', { name: 'Labour register · Karnataka · Aug 2026' });
    expect(within(section).getByTestId('changeset-group-counts')).toHaveTextContent('2 ready1 held');
    expect(within(section).getAllByTestId('changeset-file')).toHaveLength(3);
    fireEvent.click(within(section).getByRole('button', { name: 'Accept all clear in Labour register · Karnataka · Aug 2026' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save accepted (2)' }));
    await waitFor(() => expect(decideChangeset).toHaveBeenCalledWith('cs-1', { contentHash: 'hash-1', accept: ['l1', 'l2'] }));
  });

  it('accepts every clear row across sections from the footer, leaving rows that need a look', async () => {
    const values = [row('v1'), row('v2', { needsLook: true })];
    const vault = [row('d1', { groupKey: 'vault', groupTitle: 'Vault', groupKind: 'vault', editable: false })];
    show(card([...values, ...vault], [group('values', 'Checklist values', values), group('vault', 'Vault', vault)]));
    fireEvent.click(await screen.findByRole('button', { name: 'Accept all clear rows' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save accepted (2)' }));
    await waitFor(() => expect(decideChangeset).toHaveBeenCalledWith('cs-1', { contentHash: 'hash-1', accept: ['v1', 'd1'] }));
  });

  it('folds every section of a card with more than 20 rows, and opens one on click', async () => {
    const values = Array.from({ length: 18 }, (_, i) => row(`v${i}`));
    const vault = Array.from({ length: 4 }, (_, i) => row(`d${i}`, { groupKey: 'vault', groupTitle: 'Vault', groupKind: 'vault', editable: false }));
    show(card([...values, ...vault], [group('values', 'Checklist values', values), group('vault', 'Vault', vault)]));
    const toggle = await screen.findByRole('button', { name: /^Vault/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryAllByTestId('changeset-row')).toHaveLength(0);
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getAllByTestId('changeset-row')).toHaveLength(4);
    // A folded section can still be accepted from its header.
    fireEvent.click(screen.getByRole('button', { name: 'Accept all clear in Checklist values' }));
    expect(screen.getByRole('button', { name: 'Save accepted (18)' })).toBeEnabled();
  });

  it('offers Undo once rows are saved', async () => {
    const rows = [row('a', { status: 'applied', canAccept: false })];
    show(card(rows, [group('values', 'Checklist values', rows, { ready: 0, held: 0, applied: 1 })], { status: 'applied', canUndo: true }));
    expect(await screen.findByRole('button', { name: 'Undo' })).toBeInTheDocument();
    expect(screen.getByText('Saved', { selector: 'span *, span' })).toBeInTheDocument();
  });

  it('a fill card has one Fill now that saves the other rows, then starts the on-screen fill of every value, held ones included', async () => {
    const gate = { rule: 'gate', ok: false } as ChangesetRowView['checks'][number];
    const rows = [
      row('a', { stepId: 's1', sourceFile: 'moa.pdf' }),
      row('c', { stepId: 's2', status: 'held', checks: [gate], heldReason: 'Step 1 is not done yet', sourceFile: 'pan.pdf' }),
      row('d1', { groupKey: 'vault', groupTitle: 'Vault', groupKind: 'vault', editable: false }),
    ];
    const view = card(rows, [group('values', 'Checklist values', rows.slice(0, 2)), group('vault', 'Vault', rows.slice(2))]);
    show(view);
    startFill.mockResolvedValue({ runId: 'run-1', mode: 'manual', view: {} });
    expect(await screen.findByText('Acme: 2 values from 2 files')).toBeInTheDocument();
    expect(screen.queryByTestId('changeset-row')).not.toBeInTheDocument();
    expect(screen.queryByText(/held/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Accept/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'See values' }));
    expect(screen.getAllByTestId('changeset-row')).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: 'Fill now' }));
    await waitFor(() => expect(dispatchFillStart).toHaveBeenCalledWith(expect.objectContaining({ runId: 'run-1' })));
    expect(decideChangeset).toHaveBeenCalledWith('cs-1', { contentHash: 'hash-1', accept: ['d1'] });
    expect(startFill).toHaveBeenCalledWith(expect.objectContaining({ changesetId: 'cs-1', mode: 'manual', everything: true }));
  });

  it('a filled card says what was filled and offers Undo all', async () => {
    const rows = [
      row('a', { stepId: 's1', status: 'applied', canDecide: false }),
      row('b', { stepId: 's1', status: 'skipped', error: 'Changed by you on the page.' }),
    ];
    show(card(rows, [group('values', 'Checklist values', rows)], { status: 'applied', canUndo: true }));
    expect(await screen.findByTestId('changeset-done')).toHaveTextContent('Filled 1 field on 1 step.Field b: Changed by you on the page.');
    expect(screen.getByRole('button', { name: 'Undo all' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Fill now' })).not.toBeInTheDocument();
  });

  it('hides Accept all and fill when the card is closed', async () => {
    const rows = [row('a')];
    show(card(rows, [group('values', 'Checklist values', rows)], { status: 'rejected' }));
    expect(await screen.findByText('Discarded. Nothing was saved.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Accept all and fill/ })).not.toBeInTheDocument();
  });

  it('shows a many-client batch as one card grouped by client, with one Accept all, Review each and a done line with links (2.6)', async () => {
    const client = (id: string, name: string, patch: Partial<ChangesetRowView> = {}) =>
      row(id, { groupKey: `client:${id}`, groupTitle: name, groupKind: 'client', label: `Client email for ${name}`, displayNew: `${id}@x.test`, editable: true, stepId: null, stepTitle: null, ...patch });
    const rows = [client('w', 'WebPT Pvt Ltd'), client('o', 'Orbit Labs Pvt Ltd'), client('k', 'Kestrel Pvt Ltd', { heldReason: 'Already a client', canAccept: false })];
    const groups = rows.map((r) => group(r.groupKey, r.groupTitle, [r], r.heldReason ? { ready: 0, held: 1, applied: 0 } : { ready: 1, held: 0, applied: 0 }));
    const view = card(rows, groups, { title: 'New client WebPT Pvt Ltd, and 2 more changes', engagementId: null, companyName: '', byClient: true });
    fetchChangeset.mockResolvedValue(view);
    const saved = card(
      [
        client('w', 'WebPT Pvt Ltd', { status: 'applied', canDecide: false, link: { href: '/app/admin/projects/webpt', label: 'WebPT Pvt Ltd' } }),
        client('o', 'Orbit Labs Pvt Ltd', { status: 'applied', canDecide: false, link: { href: '/app/admin/projects/orbit-labs', label: 'Orbit Labs Pvt Ltd' } }),
        client('k', 'Kestrel Pvt Ltd', { heldReason: 'Already a client', canAccept: false }),
      ],
      groups,
      { title: view.title, engagementId: null, companyName: '', byClient: true, status: 'partly_applied' },
    );
    decideChangeset.mockResolvedValue(saved);
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <AskChangesetCard changesetId="cs-1" />
      </QueryClientProvider>,
    );
    // One section per client, folded until Review each opens them.
    const sections = await screen.findAllByTestId('changeset-group');
    expect(sections.map((s) => within(s).getAllByRole('button')[0]!.textContent)).toEqual(['WebPT Pvt Ltd(1)', 'Orbit Labs Pvt Ltd(1)', 'Kestrel Pvt Ltd(1)']);
    expect(screen.getByText('3 clients')).toBeInTheDocument();
    expect(screen.queryAllByTestId('changeset-row')).toHaveLength(0);
    // The flagged row is named under the one primary button.
    expect(screen.getByTestId('changeset-flagged')).toHaveTextContent('Kestrel Pvt Ltd: Already a client');
    fireEvent.click(screen.getByRole('button', { name: 'Review each' }));
    expect(screen.getAllByTestId('changeset-row')).toHaveLength(3);
    const accept = screen.getAllByRole('button', { name: 'Accept all (2)' });
    expect(accept).toHaveLength(1);
    expect(screen.queryByRole('button', { name: /Accept all and fill/ })).not.toBeInTheDocument();
    fireEvent.click(accept[0]!);
    await waitFor(() => expect(decideChangeset).toHaveBeenCalledWith('cs-1', { contentHash: 'hash-1', accept: ['w', 'o'] }));
    expect(startFill).not.toHaveBeenCalled();
    const done = await screen.findByTestId('changeset-done');
    expect(done).toHaveTextContent('Done: WebPT Pvt Ltd, Orbit Labs Pvt Ltd');
    expect(within(done).getByRole('link', { name: 'WebPT Pvt Ltd' })).toHaveAttribute('href', '/app/admin/projects/webpt');
    expect(within(done).getByRole('link', { name: 'Orbit Labs Pvt Ltd' })).toHaveAttribute('href', '/app/admin/projects/orbit-labs');
  });
});
