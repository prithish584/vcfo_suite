import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('@/lib/toast-errors', () => ({ toastError: vi.fn(), toastSuccess: vi.fn() }));
const { TeamDialog } = await import('./TeamDialog');

const calls: Array<{ url: string; method: string; body: unknown }> = [];
afterEach(() => vi.unstubAllGlobals());

describe('TeamDialog', () => {
  it('lists the team, adds by email and removes', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url, method: init?.method ?? 'GET', body: init?.body ? JSON.parse(String(init.body)) : undefined });
        if (init?.method) return new Response('{}', { status: 201 });
        return new Response(JSON.stringify({ members: [{ userId: 'u9', name: 'A Person', email: 'a@sbc.example', role: 'intern' }] }));
      }),
    );
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <TeamDialog open onOpenChange={() => {}} />
      </QueryClientProvider>,
    );
    expect(await screen.findByText('a@sbc.example')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'b@sbc.example' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'POST')).toMatchObject({ url: '/api/mis/team', body: { email: 'b@sbc.example' } }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(calls.find((c) => c.method === 'DELETE')).toMatchObject({ url: '/api/mis/team?user=u9' }));
  });
});
