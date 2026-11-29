import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BlockOf } from '@/data/ask/blocks';
import { AgentRunBlock } from './AgentRunBlock';

const RUN = 'gst:00000000-0000-4000-8000-0000000000aa';
const SESSION = 'session:00000000-0000-4000-8000-0000000000bb';

const block = (over: Partial<BlockOf<'agentRun'>> = {}): BlockOf<'agentRun'> => ({
  type: 'agentRun',
  agent: 'GSTR-3B Agent',
  company: 'Kestrel Foods',
  status: 'Your turn: consent OTP',
  tone: 'warn',
  waitingFor: 'the OTP, typed by a person',
  steps: [],
  href: '/app/lead/assist-runs',
  runId: RUN,
  controls: ['cancel'],
  ...over,
});

afterEach(() => vi.unstubAllGlobals());

const reply = (body: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), { status }));

describe('AgentRunBlock from a real run', () => {
  it('shows an agent name that starts like a registration area in full, not as an area pill', () => {
    render(<AgentRunBlock block={block()} />);
    expect(screen.getByRole('heading', { name: 'GSTR-3B Agent' })).toBeTruthy();
    expect(screen.queryByText('GST', { exact: true })).toBeNull();
    expect(screen.getByText('Your turn: consent OTP')).toBeTruthy();
    expect(screen.getByText('the OTP, typed by a person')).toBeTruthy();
  });

  it('a block with no run id shows no buttons', () => {
    render(<AgentRunBlock block={block({ runId: undefined, controls: undefined })} />);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('asks before it stops a run, then sends the stop and redraws from the run', async () => {
    const fetch = reply({ ok: true, summary: 'Stopped GSTR-3B Agent for Kestrel Foods.', block: block({ status: 'Cancelled', tone: 'idle', waitingFor: undefined, controls: undefined }) });
    vi.stubGlobal('fetch', fetch);
    render(<AgentRunBlock block={block()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Stop run GSTR-3B Agent' }));
    expect(fetch).not.toHaveBeenCalled();
    expect(screen.getByText('Stop this run? It cannot be carried on afterwards.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Stop run' }));
    await waitFor(() => expect(screen.getByText('Cancelled')).toBeTruthy());
    expect(fetch).toHaveBeenCalledWith(`/api/agent-runs/${encodeURIComponent(RUN)}/control`, expect.objectContaining({ method: 'POST', body: JSON.stringify({ control: 'cancel', confirm: true }) }));
    expect(screen.getByText('Stopped GSTR-3B Agent for Kestrel Foods.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Stop run/ })).toBeNull();
  });

  it('"Keep it" sends nothing', () => {
    const fetch = reply({});
    vi.stubGlobal('fetch', fetch);
    render(<AgentRunBlock block={block()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Stop run GSTR-3B Agent' }));
    fireEvent.click(screen.getByRole('button', { name: 'Keep it' }));
    expect(fetch).not.toHaveBeenCalled();
  });

  it('pauses a live session at once and shows the reason when a control is refused', async () => {
    const fetch = reply({ ok: false, error: 'Only the person who started this session, or an admin or manager, can do that.' }, 409);
    vi.stubGlobal('fetch', fetch);
    render(<AgentRunBlock block={block({ agent: 'Name Reservation Agent', runId: SESSION, status: 'Running', controls: ['pause', 'cancel'] })} />);
    fireEvent.click(screen.getByRole('button', { name: 'Pause Name Reservation Agent' }));
    await waitFor(() => expect(screen.getByText(/^Only the person who started/)).toBeTruthy());
    expect(fetch).toHaveBeenCalledWith(`/api/agent-runs/${encodeURIComponent(SESSION)}/control`, expect.objectContaining({ body: JSON.stringify({ control: 'pause' }) }));
  });
});
