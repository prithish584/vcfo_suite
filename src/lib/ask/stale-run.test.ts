import { beforeEach, describe, expect, it, vi } from 'vitest';

const failAskDrop = vi.fn();
const failAgentRun = vi.fn();
vi.mock('server-only', () => ({}));
vi.mock('@/lib/ask/drop/run', () => ({ failAskDrop: (...a: unknown[]) => failAskDrop(...a) }));
vi.mock('@/lib/ask/agent/run', () => ({ failAgentRun: (...a: unknown[]) => failAgentRun(...a) }));

const { isStaleRun, reapIfStale, STALE_RUN_LINE } = await import('./stale-run');

const now = new Date('2026-12-10T12:00:00Z');
const minutesAgo = (m: number) => new Date(now.getTime() - m * 60_000);

beforeEach(() => vi.clearAllMocks());

describe('stale runs', () => {
  it('counts a working run silent for over 30 minutes as stopped, and nothing else', () => {
    expect(isStaleRun({ id: 'r', kind: 'fixed_workflow', workflow: 'drop', status: 'running', updatedAt: minutesAgo(31) }, now)).toBe(true);
    expect(isStaleRun({ id: 'r', kind: 'fixed_workflow', workflow: 'drop', status: 'running', updatedAt: minutesAgo(5) }, now)).toBe(false);
    expect(isStaleRun({ id: 'r', kind: 'agent', workflow: null, status: 'waiting_approval', updatedAt: minutesAgo(600) }, now)).toBe(false);
    expect(isStaleRun({ id: 'r', kind: 'agent', workflow: null, status: 'done', updatedAt: minutesAgo(600) }, now)).toBe(false);
  });

  it('fails a stopped folder read or agent run with a clear chat line', async () => {
    await expect(reapIfStale({ id: 'd1', kind: 'fixed_workflow', workflow: 'drop', status: 'running', updatedAt: minutesAgo(45) }, now)).resolves.toBe(true);
    expect(failAskDrop).toHaveBeenCalledWith('d1', expect.any(Error), STALE_RUN_LINE);
    await expect(reapIfStale({ id: 'a1', kind: 'agent', workflow: null, status: 'queued', updatedAt: minutesAgo(45) }, now)).resolves.toBe(true);
    expect(failAgentRun).toHaveBeenCalledWith('a1', expect.any(Error), STALE_RUN_LINE);
  });

  it('leaves a run that is still moving alone', async () => {
    await expect(reapIfStale({ id: 'd2', kind: 'fixed_workflow', workflow: 'drop', status: 'running', updatedAt: minutesAgo(2) }, now)).resolves.toBe(false);
    expect(failAskDrop).not.toHaveBeenCalled();
  });
});
