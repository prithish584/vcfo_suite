import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthContext } from '@/auth/guards';

/** The decide route's wake-up: the event goes to every run's card, the run id back only to its owner. */

const lead: AuthContext = { userId: 'lead-a', email: 'a@x.test', name: 'A', role: 'intern' };
const summary = vi.fn();
const ownRun = vi.fn();
const send = vi.fn(async (..._a: unknown[]) => undefined);
let loopOn = true;
vi.mock('@/db/repositories/ask-changesets', () => ({ getAskChangesetSummary: (...a: unknown[]) => summary(...a) }));
vi.mock('@/db/repositories/ask-runs', () => ({ getOwnAskRun: (...a: unknown[]) => ownRun(...a) }));
vi.mock('@/jobs/client', () => ({ inngest: { send: (...a: unknown[]) => send(...a) } }));
const continueInline = vi.fn(async (..._a: unknown[]) => undefined);
vi.mock('./run', () => ({ continueAgentInline: (...a: unknown[]) => continueInline(...a) }));
vi.mock('@/lib/ask/config', () => ({ askFlags: () => ({ agentLoop: loopOn }) }));

const { notifyAgentDecision } = await import('./notify');

beforeEach(() => {
  vi.clearAllMocks();
  loopOn = true;
  summary.mockResolvedValue({ changeset: { runId: 'run-1' }, rows: [] });
  ownRun.mockResolvedValue({ id: 'run-1', kind: 'agent' });
});

describe('notifyAgentDecision', () => {
  it('wakes the run and hands its id back to the owner who decided', async () => {
    expect(await notifyAgentDecision(lead, 'cs-1')).toBe('run-1');
    expect(send).toHaveBeenCalledWith({ name: 'ask/agent.decided', data: { runId: 'run-1', changesetId: 'cs-1' } });
  });

  it('still wakes the run for someone else, but gives them no run to poll', async () => {
    ownRun.mockResolvedValue(null);
    expect(await notifyAgentDecision(lead, 'cs-1')).toBeNull();
    expect(send).toHaveBeenCalled();
  });

  it('gives no run id for a drop run, a card with no run, or with the loop off', async () => {
    ownRun.mockResolvedValue({ id: 'run-1', kind: 'drop' });
    expect(await notifyAgentDecision(lead, 'cs-1')).toBeNull();
    summary.mockResolvedValue({ changeset: { runId: null }, rows: [] });
    expect(await notifyAgentDecision(lead, 'cs-1')).toBeNull();
    loopOn = false;
    expect(await notifyAgentDecision(lead, 'cs-1')).toBeNull();
  });

  it('carries on in this process when no Inngest job is there to wake, and still hands the run id back', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    send.mockRejectedValueOnce(new Error('no inngest'));
    expect(await notifyAgentDecision(lead, 'cs-1')).toBe('run-1');
    expect(continueInline).toHaveBeenCalledWith('run-1', 'cs-1');
    warn.mockRestore();
  });

  it('never throws when the card cannot be read', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    summary.mockRejectedValueOnce(new Error('db down'));
    expect(await notifyAgentDecision(lead, 'cs-1')).toBeNull();
    error.mockRestore();
  });
});
