import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AuthContext } from '@/auth/guards';

/**
 * A person cancels their agent run (Phase 4, A3): the row moves through the repository, the card the
 * run waits on expires, the chat says so, and the Inngest run gets the cancel event its `cancelOn`
 * listens for.
 */

vi.mock('server-only', () => ({}));

const cancelAskRun = vi.fn();
const getAskChangesetForDecision = vi.fn();
const setAskChangesetStatus = vi.fn();
const appendAskMessage = vi.fn(async (..._a: unknown[]) => ({ id: 'msg-1' }));
const send = vi.fn(async (..._a: unknown[]) => undefined);

vi.mock('@/db/repositories/ask-runs', () => ({ cancelAskRun: (...a: unknown[]) => cancelAskRun(...a) }));
vi.mock('@/db/repositories/ask-changesets', () => ({
  getAskChangesetForDecision: (...a: unknown[]) => getAskChangesetForDecision(...a),
  setAskChangesetStatus: (...a: unknown[]) => setAskChangesetStatus(...a),
}));
vi.mock('@/db/repositories/ask-messages', () => ({ appendAskMessage: (...a: unknown[]) => appendAskMessage(...a) }));
vi.mock('@/jobs/client', () => ({ inngest: { send: (...a: unknown[]) => send(...a), createFunction: (opts: unknown) => ({ opts }) } }));

const { cancelAgentRunByPerson, AGENT_CANCELLED_COPY } = await import('./cancel');
const { ASK_AGENT_CANCELLED_EVENT } = await import('./types');

const RUN = '55555555-5555-4555-8555-555555555555';
const CARD = '66666666-6666-4666-8666-666666666666';
const me: AuthContext = { userId: 'u-1', email: 'm@vcfo.local', name: 'Mira', role: 'manager' };

beforeEach(() => vi.clearAllMocks());

describe('cancelAgentRunByPerson', () => {
  it('cancels the row, expires the waiting card, says so in the chat and stops the Inngest run', async () => {
    cancelAskRun.mockResolvedValue({ id: RUN, conversationId: 'conv-1', status: 'waiting_approval', state: { agent: { pending: { changesetId: CARD } } } });
    const found = { owner: true, changeset: { id: CARD, status: 'proposed' } };
    getAskChangesetForDecision.mockResolvedValue(found);
    expect(await cancelAgentRunByPerson(me, RUN)).toBe('cancelled');
    expect(cancelAskRun).toHaveBeenCalledWith(me, RUN);
    expect(setAskChangesetStatus).toHaveBeenCalledWith(me, found, 'expired');
    expect(appendAskMessage).toHaveBeenCalledWith(me, 'conv-1', expect.objectContaining({ text: AGENT_CANCELLED_COPY, path: 'agent_run' }));
    expect(send).toHaveBeenCalledWith({ name: ASK_AGENT_CANCELLED_EVENT, data: { runId: RUN } });
  });

  it('expires every card the run still waits on when one turn prepared several', async () => {
    const SECOND = '77777777-7777-4777-8777-777777777777';
    cancelAskRun.mockResolvedValue({
      id: RUN,
      conversationId: null,
      status: 'waiting_approval',
      state: { agent: { pending: { changesetId: CARD, next: [{ changesetId: SECOND, toolUseIds: ['w2'], line: '' }] } } },
    });
    getAskChangesetForDecision.mockImplementation(async (_ctx: unknown, id: string) => ({ owner: true, changeset: { id, status: 'proposed' } }));
    await cancelAgentRunByPerson(me, RUN);
    expect(setAskChangesetStatus.mock.calls.map(([, found]) => (found as { changeset: { id: string } }).changeset.id)).toEqual([CARD, SECOND]);
  });

  it('a running run with no card cancels without touching any card', async () => {
    cancelAskRun.mockResolvedValue({ id: RUN, conversationId: null, status: 'running', state: { agent: { pending: null } } });
    expect(await cancelAgentRunByPerson(me, RUN)).toBe('cancelled');
    expect(getAskChangesetForDecision).not.toHaveBeenCalled();
    expect(appendAskMessage).not.toHaveBeenCalled();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('a decided card is left as it is', async () => {
    cancelAskRun.mockResolvedValue({ id: RUN, conversationId: null, status: 'waiting_approval', state: { agent: { pending: { changesetId: CARD } } } });
    getAskChangesetForDecision.mockResolvedValue({ owner: true, changeset: { id: CARD, status: 'applied' } });
    await cancelAgentRunByPerson(me, RUN);
    expect(setAskChangesetStatus).not.toHaveBeenCalled();
  });

  it('a run that is not the person’s, not open or not an agent run is not cancelled, and no event goes', async () => {
    cancelAskRun.mockResolvedValue(null);
    expect(await cancelAgentRunByPerson(me, RUN)).toBe('not_open');
    expect(send).not.toHaveBeenCalled();
  });

  it('an Inngest outage does not undo the cancel', async () => {
    cancelAskRun.mockResolvedValue({ id: RUN, conversationId: null, status: 'running', state: {} });
    send.mockRejectedValueOnce(new Error('no inngest'));
    expect(await cancelAgentRunByPerson(me, RUN)).toBe('cancelled');
  });
});

describe('the job listens for the cancel', () => {
  it('cancelOn matches the cancel event on the run id', async () => {
    const { ASK_RUN_CANCEL_ON, askRun } = await import('@/jobs/ask-run');
    expect(ASK_RUN_CANCEL_ON).toEqual([{ event: ASK_AGENT_CANCELLED_EVENT, match: 'data.runId' }]);
    expect((askRun as unknown as { opts: { cancelOn: unknown } }).opts.cancelOn).toEqual([...ASK_RUN_CANCEL_ON]);
    // The dynamic import of the job pulls in the whole agent and takes longer than 5 s under the full suite.
  }, 30_000);
});
