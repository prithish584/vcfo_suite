import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const toastError = vi.fn();
vi.mock('@/lib/toast-errors', () => ({ toastError: (...a: unknown[]) => toastError(...a), toastSuccess: vi.fn() }));
const { CfoNotesCard } = await import('./CfoNotesCard');

const calls: Array<{ url: string; method: string; body: unknown }> = [];
const note = (id: string, over: object = {}) => ({ id, category: 'margin', flag: 'info', text: `Note ${id}`, source: 'ai', status: 'draft', numberCheck: 'ok', signalIds: [], ...over });

function renderIt(state: { notes: unknown[]; job: unknown }, post: { status: number; body: unknown } = { status: 202, body: { status: 'queued' } }) {
  calls.length = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (init?.method) return new Response(JSON.stringify(post.body), { status: post.status });
      return new Response(JSON.stringify(state), { status: 200 });
    }),
  );
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <CfoNotesCard bookId="b1" month="2026-04" />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
  toastError.mockClear();
});

describe('CfoNotesCard', () => {
  it('empty: Generate sends the tone, count and focus', async () => {
    renderIt({ notes: [], job: null });
    await screen.findByText(/Nothing yet for/);
    fireEvent.change(screen.getByLabelText('Tone'), { target: { value: 'board' } });
    fireEvent.click(screen.getByLabelText('Cash'));
    fireEvent.click(screen.getByRole('button', { name: 'Generate notes' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')).toMatchObject({ url: '/api/mis/books/b1/months/2026-04/notes/generate', body: { tone: 'board', count: 4, focus: ['cash'] } }));
  });

  it('shows the steps while a run is going', async () => {
    renderIt({ notes: [], job: { status: 'running', startedAt: '2026-11-30T00:00:00Z' } });
    expect(await screen.findByText('Generating…')).toBeTruthy();
    expect(screen.getByText(/\[\.\.\] Writing notes/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Generate notes' })).toHaveProperty('disabled', true);
  });

  it('drafts: [!!] blocks Accept, and Accept all accepts only the checked drafts', async () => {
    renderIt({ notes: [note('n1'), note('n2', { numberCheck: 'failed' }), note('n3', { status: 'accepted', source: 'manual' })], job: { status: 'done', startedAt: 'x' } });
    expect(await screen.findByText('AI-generated')).toBeTruthy();
    expect(screen.getByText(/\[!!\] a number is not in the MIS/)).toBeTruthy();
    expect(screen.getByText('Accepted 1 of 3')).toBeTruthy();
    const accepts = screen.getAllByRole('button', { name: 'Accept' });
    expect(accepts.map((b) => (b as HTMLButtonElement).disabled)).toEqual([false, true]);
    fireEvent.click(screen.getByRole('button', { name: 'Accept all [OK]' }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'PATCH')).toEqual([{ url: '/api/mis/notes/n1', method: 'PATCH', body: { action: 'accept' } }]));
  });

  it('edit and write-my-own save through the dialog', async () => {
    renderIt({ notes: [note('n2', { numberCheck: 'failed' })], job: null }, { status: 200, body: { note: {} } });
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('Text'), { target: { value: 'Workspace lost money.' } });
    fireEvent.click(screen.getByLabelText('Needs decision'));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'PATCH')).toMatchObject({ url: '/api/mis/notes/n2', body: { action: 'edit', text: 'Workspace lost money.', category: 'margin', flag: 'needs_decision' } }));
    fireEvent.click(screen.getByRole('button', { name: 'Write my own' }));
    fireEvent.change(await screen.findByLabelText('Text'), { target: { value: 'Cash is fine.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')).toMatchObject({ url: '/api/mis/books/b1/months/2026-04/notes', body: { text: 'Cash is fine.' } }));
  });

  it('with AI not set up, hides Generate and keeps Write my own', async () => {
    renderIt({ notes: [], job: null }, { status: 503, body: { error: 'ai_unavailable' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Generate notes' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Generate notes' })).toBeNull());
    expect(screen.getByRole('button', { name: 'Write my own' })).toBeTruthy();
    expect(toastError).toHaveBeenCalledWith('Could not generate notes', expect.stringMatching(/not set up/));
  });
});
