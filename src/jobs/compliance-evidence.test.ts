import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The evidence run job: the handler runs steps until one is done, a SharePoint refusal that needs
 * a reconnect stops the run at once, and the queue runs the same steps in this process when
 * Inngest is missing or refuses the event. Nothing reaches a database or SharePoint.
 */

const sent: unknown[] = [];
let sendFails = false;
vi.mock('@/jobs/client', () => ({
  inngest: {
    createFunction: (...args: unknown[]) => args,
    send: async (event: unknown) => {
      if (sendFails) throw new Error('no inngest');
      sent.push(event);
    },
  },
}));
const evidenceStep = vi.fn();
const fail = vi.fn();
vi.mock('@/db/repositories/compliance-evidence', () => ({
  systemEvidenceStep: (...a: unknown[]) => evidenceStep(...a),
  systemFailEvidenceRun: (...a: unknown[]) => fail(...a),
}));
vi.mock('@/lib/onboarding/evidence/sharepoint', () => ({ openEvidenceSource: vi.fn() }));

const { complianceEvidenceRun, evidenceRunHandler, queueEvidenceRun, runEvidenceInline, EVIDENCE_RUN_EVENT, EVIDENCE_RUN_MAX_STEPS } = await import('./compliance-evidence');

const RUN_ID = '22222222-2222-4222-8222-222222222222';
const step = { run: async <T>(_id: string, fn: () => Promise<T>) => fn() };
const deps = { openSource: vi.fn() };
const env = { ...process.env };
const reconnectError = () => Object.assign(new Error('Reconnect Microsoft 365'), { status: 401, reconnect: true });

beforeEach(() => {
  vi.clearAllMocks();
  fail.mockResolvedValue(undefined);
  sent.length = 0;
  sendFails = false;
  delete process.env.INNGEST_EVENT_KEY;
  delete process.env.INNGEST_DEV;
});
afterEach(() => {
  process.env = { ...env };
});

describe('evidenceRunHandler', () => {
  it('runs steps until the run stops for review or is applied', async () => {
    evidenceStep
      .mockResolvedValueOnce({ done: false, status: 'preview', phase: 'listing' })
      .mockResolvedValueOnce({ done: false, status: 'preview', phase: 'reading' })
      .mockResolvedValueOnce({ done: true, status: 'preview', phase: 'review' });
    expect(await evidenceRunHandler({ event: { data: { runId: RUN_ID } }, step, deps })).toEqual({ runId: RUN_ID, status: 'preview' });
    expect(evidenceStep).toHaveBeenCalledTimes(3);
    expect(evidenceStep).toHaveBeenCalledWith(RUN_ID, deps);
  });

  it('stops at once and asks for a reconnect when the token cannot refresh', async () => {
    const error = reconnectError();
    evidenceStep.mockRejectedValueOnce(error);
    expect(await evidenceRunHandler({ event: { data: { runId: RUN_ID } }, step, deps })).toEqual({ runId: RUN_ID, status: 'failed' });
    expect(evidenceStep).toHaveBeenCalledTimes(1);
    expect(fail).toHaveBeenCalledWith(RUN_ID, error);
  });

  it('throws any other failure so Inngest retries it', async () => {
    evidenceStep.mockRejectedValueOnce(new Error('Graph 503'));
    await expect(evidenceRunHandler({ event: { data: { runId: RUN_ID } }, step, deps })).rejects.toThrow('Graph 503');
    expect(fail).not.toHaveBeenCalled();
  });

  it('skips a bad payload and fails a run that never ends', async () => {
    expect(await evidenceRunHandler({ event: { data: { runId: 'x' } }, step, deps })).toEqual({ skipped: 'invalid_payload' });
    evidenceStep.mockResolvedValue({ done: false, status: 'publishing', phase: 'applying' });
    expect(await evidenceRunHandler({ event: { data: { runId: RUN_ID } }, step, deps })).toEqual({ runId: RUN_ID, status: 'failed' });
    expect(evidenceStep).toHaveBeenCalledTimes(EVIDENCE_RUN_MAX_STEPS);
    expect(fail).toHaveBeenCalledWith(RUN_ID, expect.stringContaining('Resume'));
  });

  it('is registered for its event, one at a time per run, and records a final failure', async () => {
    const [config, trigger] = complianceEvidenceRun as unknown as [
      { id: string; concurrency: { key: string }; onFailure: (a: unknown) => Promise<void> },
      { event: string },
    ];
    expect(config.id).toBe('compliance-evidence-run');
    expect(config.concurrency.key).toBe('event.data.runId');
    expect(trigger.event).toBe(EVIDENCE_RUN_EVENT);
    const error = new Error('gave up');
    await config.onFailure({ event: { data: { event: { data: { runId: RUN_ID } } } }, error });
    expect(fail).toHaveBeenCalledWith(RUN_ID, error);
  });
});

describe('queueEvidenceRun', () => {
  it('runs inline when Inngest is not configured', async () => {
    evidenceStep.mockResolvedValueOnce({ done: true, status: 'published', phase: 'applied' });
    const tasks: Array<() => Promise<void>> = [];
    expect(await queueEvidenceRun(RUN_ID, (task) => tasks.push(task))).toBe('inline');
    expect(sent).toEqual([]);
    expect(tasks).toHaveLength(1);
    await tasks[0]();
    expect(evidenceStep).toHaveBeenCalledTimes(1);
  });

  it('sends the event when Inngest is configured, and falls back inline when it refuses', async () => {
    process.env.INNGEST_EVENT_KEY = 'test-key';
    const schedule = vi.fn();
    expect(await queueEvidenceRun(RUN_ID, schedule)).toBe('queued');
    expect(sent).toEqual([{ name: EVIDENCE_RUN_EVENT, data: { runId: RUN_ID } }]);
    expect(schedule).not.toHaveBeenCalled();

    sendFails = true;
    expect(await queueEvidenceRun(RUN_ID, schedule)).toBe('inline');
    expect(schedule).toHaveBeenCalledTimes(1);
  });
});

describe('runEvidenceInline', () => {
  it('never throws, and records the failure on the run', async () => {
    const error = reconnectError();
    evidenceStep.mockResolvedValueOnce({ done: false, status: 'preview', phase: 'listing' }).mockRejectedValueOnce(error);
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(runEvidenceInline(RUN_ID, deps)).resolves.toBeUndefined();
    expect(fail).toHaveBeenCalledWith(RUN_ID, error);

    fail.mockRejectedValueOnce(new Error('db down'));
    evidenceStep.mockRejectedValueOnce(new Error('Graph 503'));
    await expect(runEvidenceInline(RUN_ID, deps)).resolves.toBeUndefined();
    spy.mockRestore();
  });
});
