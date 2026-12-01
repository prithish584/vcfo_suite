import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('@/lib/toast-errors', () => ({ toastError: vi.fn(), toastSuccess: vi.fn() }));
const { DeleteBookDialog } = await import('./DeleteBookDialog');

afterEach(() => vi.unstubAllGlobals());

describe('DeleteBookDialog', () => {
  it('stays off until the client name is typed, then deletes and reports back', async () => {
    const calls: Array<{ url: string; method?: string; body?: unknown }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url, method: init?.method, body: init?.body ? JSON.parse(String(init.body)) : undefined });
        return new Response(JSON.stringify({ deleted: true, files: 2 }));
      }),
    );
    const onDeleted = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <DeleteBookDialog book={{ id: 'b1', orgName: 'asdf' }} open onOpenChange={() => {}} onDeleted={onDeleted} />
      </QueryClientProvider>,
    );
    const button = screen.getByRole('button', { name: 'Delete MIS' });
    expect(button).toHaveProperty('disabled', true);
    fireEvent.change(screen.getByLabelText('Type asdf to confirm'), { target: { value: 'asdf' } });
    expect(button).toHaveProperty('disabled', false);
    fireEvent.click(button);
    await waitFor(() => expect(onDeleted).toHaveBeenCalled());
    expect(calls[0]).toEqual({ url: '/api/mis/books/b1', method: 'DELETE', body: { confirmName: 'asdf' } });
  });
});
