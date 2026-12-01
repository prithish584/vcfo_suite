import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AskContext } from '../ask-context';
import { PlanCard } from '../PlanCard';

/** The plan card (ask-general item 1.12): numbered steps tagged Read or Write, one main Run button that calls the plan route. */

const RUN = '55555555-5555-4555-8555-555555555555';
const plan = {
  goal: 'Add WebPT to VCFO Suite',
  steps: [
    { text: 'Find WebPT in SharePoint', kind: 'read' as const },
    { text: 'Create WebPT as a client with a project', kind: 'write' as const },
    { text: 'Fetch its files from SharePoint', kind: 'write' as const },
  ],
};

const fetchMock = vi.fn();
const resumeRun = vi.fn();

function show() {
  return render(
    <AskContext.Provider value={{ resumeRun } as never}>
      <PlanCard runId={RUN} plan={plan} />
    </AskContext.Provider>,
  );
}

const sent = () => {
  const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
  return { url, method: init.method, body: JSON.parse(String(init.body)) };
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe('PlanCard', () => {
  it('shows the goal and numbered steps, each tagged Read or Write, with one main Run button', () => {
    show();
    expect(screen.getByText('Add WebPT to VCFO Suite')).toBeTruthy();
    const items = within(screen.getByRole('list', { name: 'Steps' })).getAllByRole('listitem');
    expect(items).toHaveLength(3);
    expect(items[0]!.textContent).toBe('1.Find WebPT in SharePointRead');
    expect(items[1]!.textContent).toBe('2.Create WebPT as a client with a projectWrite');
    expect(within(items[2]!).getByText('Write')).toBeTruthy();
    expect(screen.getByText('2 steps change data; each change comes to you as a card first.')).toBeTruthy();
    const buttons = screen.getAllByRole('button').map((b) => b.textContent);
    expect(buttons).toEqual(['Run', 'Edit', 'Cancel']);
    // Only Run uses the main (brand) style.
    expect(screen.getByRole('button', { name: 'Run' }).className).toContain('bg-brand');
    expect(screen.getByRole('button', { name: 'Edit' }).className).not.toContain('bg-brand ');
  });

  it('Run calls the plan route and picks the run poll up again', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ ok: true, status: 'running', runId: RUN }), { status: 200 }));
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Run' }));
    await waitFor(() => expect(resumeRun).toHaveBeenCalledWith(RUN));
    expect(sent()).toEqual({ url: `/api/ask/runs/${RUN}/plan`, method: 'POST', body: { action: 'run' } });
    expect(screen.getByRole('status').textContent).toContain('Running the plan');
    expect(screen.queryByRole('button', { name: 'Run' })).toBeNull();
  });

  it('Edit sends the edited steps back', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ ok: true, status: 'running', runId: RUN }), { status: 200 }));
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByLabelText('Step 2'), { target: { value: 'Create WebPT as a client only' } });
    fireEvent.click(screen.getByRole('button', { name: 'Remove step 3' }));
    fireEvent.click(screen.getByRole('button', { name: 'Run edited plan' }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(sent().body).toEqual({
      action: 'edit',
      plan: { goal: plan.goal, steps: [plan.steps[0], { text: 'Create WebPT as a client only', kind: 'write' }] },
    });
  });

  it('Cancel stops the run and says nothing changed; an error keeps the buttons', async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: 'This plan has already been decided.' }), { status: 409 }));
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Run' }));
    expect((await screen.findByRole('alert')).textContent).toBe('This plan has already been decided.');
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ ok: true, status: 'cancelled', runId: RUN }), { status: 200 }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect((await screen.findByRole('status')).textContent).toBe('Cancelled. Nothing was changed.');
    expect(resumeRun).not.toHaveBeenCalled();
  });
});
