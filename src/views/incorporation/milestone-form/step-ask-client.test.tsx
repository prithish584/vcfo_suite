import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { StepFieldState } from '@/lib/steps/field-states';
import { StepAskClient } from './step-ask-client';

/**
 * The step page's one Ask client button (Dec 2026): it lists the step's fields with ticks,
 * opens with the empty, asked and sent-back ones ticked, and sends them in one `ask_many` call.
 */

let role = 'intern';
let states: StepFieldState[] = [];

vi.mock('@/context/AppContext', () => ({ useApp: () => ({ user: { role } }) }));
vi.mock('@/hooks/use-step-field-states', () => ({
  stepFieldStatesKey: () => ['step-field-states'],
  useStepFieldStates: () => ({ isSuccess: true, isLoading: false, isError: false, data: states }),
}));
vi.mock('@/components/ui/toast-saved', () => ({ toastSaved: vi.fn() }));

const fields = [
  { id: 'pan', label: 'PAN' },
  { id: 'address', label: 'Address' },
  { id: 'email', label: 'Email' },
];

function renderButton() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <StepAskClient engagementId="eng-1" itemId="pre-1" stepTitle="Name application" fields={fields} values={{ email: 'a@b.in' }} />
    </QueryClientProvider>,
  );
}

describe('StepAskClient', () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    role = 'intern';
    states = [
      {
        engagementId: 'eng-1',
        itemId: 'pre-1',
        fieldId: 'address',
        state: 'asked',
        askedAt: new Date().toISOString(),
        reviewedAt: null,
        actorId: null,
        updatedAt: new Date().toISOString(),
      },
    ];
    fetchMock.mockReset();
    fetchMock.mockResolvedValue({ ok: true, json: async () => ({ ok: true, asked: 1, reminded: 1 }) });
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('renders nothing for a client', () => {
    role = 'client';
    renderButton();
    expect(screen.queryByRole('button', { name: 'Ask client' })).toBeNull();
  });

  it('opens with empty and asked fields ticked and sends them in one call', async () => {
    renderButton();
    fireEvent.click(screen.getByRole('button', { name: 'Ask client' }));
    await waitFor(() => expect(screen.getByRole('checkbox', { name: 'PAN' }).getAttribute('data-state')).toBe('checked'));
    expect(screen.getByRole('checkbox', { name: 'Address' }).getAttribute('data-state')).toBe('checked');
    expect(screen.getByRole('checkbox', { name: 'Email' }).getAttribute('data-state')).toBe('unchecked');

    fireEvent.click(screen.getByRole('button', { name: 'Send (2)' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('/api/engagements/eng-1/field-states');
    expect(JSON.parse(init.body)).toEqual({
      itemId: 'pre-1',
      action: 'ask_many',
      fields: [
        { fieldId: 'pan', label: 'PAN' },
        { fieldId: 'address', label: 'Address' },
      ],
    });
  });
});
