import { beforeEach, describe, expect, it, vi } from 'vitest';

const recoverStaleDrop = vi.fn(async (..._a: unknown[]) => true);
const failAgentRun = vi.fn();
vi.mock('server-only', () => ({}));
vi.mock('@/lib/ask/drop/run', () => ({ recoverStaleDrop: (...a: unknown[]) => recoverStaleDrop(...a) }));
vi.mock('@/lib/ask/agent/run', () => ({ failAgentRun: (...a: unknown[]) => failAgentRun(...a) }));

const { isStaleRun, reapIfStale, STALE_INLINE_MS, STALE_RUN_LINE } = await import('./stale-run');

const now = new Date('2026-12-10T12:00:00Z');
const minutesAgo = (m: number) => new Date(now.getTime() - m * 60_000);
const inline = { inline: true };

beforeEach(() => vi.clearAllMocks());

describe('stale runs', () => {
  it('counts a working run silent for over 30 minutes as stopped, and nothing else', () => {
    expect(isStaleRun({ id: 'r', kind: 'fixed_workflow', workflow: 'drop', status: 'running', updatedAt: minutesAgo(31) }, now)).toBe(true);
    expect(isStaleRun({ id: 'r', kind: 'fixed_workflow', workflow: 'drop', status: 'running', updatedAt: minutesAgo(5) }, now)).toBe(false);
    expect(isStaleRun({ id: 'r', kind: 'agent', workflow: null, status: 'waiting_approval', updatedAt: minutesAgo(600) }, now)).toBe(false);
    expect(isStaleRun({ id: 'r', kind: 'agent', workflow: null, status: 'done', updatedAt: minutesAgo(600) }, now)).toBe(false);
  });

  it('counts a drop inside the web server as stopped after two silent minutes, its heartbeat having stopped', () => {
    expect(STALE_INLINE_MS).toBe(2 * 60_000);
    expect(isStaleRun({ id: 'r', kind: 'fixed_workflow', workflow: 'drop', status: 'running', updatedAt: minutesAgo(2.5), state: inline }, now)).toBe(true);
    expect(isStaleRun({ id: 'r', kind: 'fixed_workflow', workflow: 'drop', status: 'running', updatedAt: minutesAgo(1), state: inline }, now)).toBe(false);
    // Waiting its turn behind another drop of the same person still beats, so it stays fresh.
    expect(isStaleRun({ id: 'r', kind: 'fixed_workflow', workflow: 'drop', status: 'queued', updatedAt: minutesAgo(0.5), state: inline }, now)).toBe(false);
  });

  it('hands a stopped drop to the recovery with the cut-off its clock gives, and fails a stopped agent run', async () => {
    await expect(reapIfStale({ id: 'd1', kind: 'fixed_workflow', workflow: 'drop', status: 'running', updatedAt: minutesAgo(3), state: inline }, now)).resolves.toBe(true);
    expect(recoverStaleDrop).toHaveBeenCalledWith('d1', new Date(now.getTime() - STALE_INLINE_MS));
    await expect(reapIfStale({ id: 'd2', kind: 'fixed_workflow', workflow: 'drop', status: 'running', updatedAt: minutesAgo(45) }, now)).resolves.toBe(true);
    expect(recoverStaleDrop).toHaveBeenCalledWith('d2', minutesAgo(30));
    await expect(reapIfStale({ id: 'a1', kind: 'agent', workflow: null, status: 'queued', updatedAt: minutesAgo(45) }, now)).resolves.toBe(true);
    expect(failAgentRun).toHaveBeenCalledWith('a1', expect.any(Error), STALE_RUN_LINE);
  });

  it('says false when another request already took the stopped drop', async () => {
    recoverStaleDrop.mockResolvedValueOnce(false);
    await expect(reapIfStale({ id: 'd3', kind: 'fixed_workflow', workflow: 'drop', status: 'running', updatedAt: minutesAgo(45) }, now)).resolves.toBe(false);
  });

  it('leaves a run that is still moving alone', async () => {
    await expect(reapIfStale({ id: 'd2', kind: 'fixed_workflow', workflow: 'drop', status: 'running', updatedAt: minutesAgo(2) }, now)).resolves.toBe(false);
    expect(recoverStaleDrop).not.toHaveBeenCalled();
  });
});
