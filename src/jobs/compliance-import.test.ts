import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The tracker publish job: the handler runs publish steps until one is done, and the queue runs
 * the same steps in this process when Inngest is missing or refuses the event.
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
const chunk = vi.fn();
const fail = vi.fn();
vi.mock('@/db/repositories/compliance-imports', () => ({
  systemPublishTrackerChunk: (...a: unknown[]) => chunk(...a),
  systemFailTrackerImport: (...a: unknown[]) => fail(...a),
}));

const { queueTrackerPublish, runTrackerPublishInline, trackerPublishHandler, TRACKER_PUBLISH_EVENT, TRACKER_PUBLISH_MAX_STEPS } = await import('./compliance-import');

const IMPORT_ID = '22222222-2222-4222-8222-222222222222';
const step = { run: async <T>(_id: string, fn: () => Promise<T>) => fn() };
const env = { ...process.env };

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

describe('trackerPublishHandler', () => {
  it('runs steps until the publish is done', async () => {
    chunk.mockResolvedValueOnce({ done: false, status: 'publishing' }).mockResolvedValueOnce({ done: true, status: 'published' });
    expect(await trackerPublishHandler({ event: { data: { importId: IMPORT_ID } }, step })).toEqual({ importId: IMPORT_ID, status: 'published' });
    expect(chunk).toHaveBeenCalledTimes(2);
  });

  it('skips a bad payload and fails a publish that never ends', async () => {
    expect(await trackerPublishHandler({ event: { data: { importId: 'x' } }, step })).toEqual({ skipped: 'invalid_payload' });
    chunk.mockResolvedValue({ done: false, status: 'publishing' });
    expect(await trackerPublishHandler({ event: { data: { importId: IMPORT_ID } }, step })).toEqual({ importId: IMPORT_ID, status: 'failed' });
    expect(chunk).toHaveBeenCalledTimes(TRACKER_PUBLISH_MAX_STEPS);
    expect(fail).toHaveBeenCalledWith(IMPORT_ID, expect.stringContaining('Resume'));
  });
});

describe('queueTrackerPublish', () => {
  it('runs inline when Inngest is missing', async () => {
    chunk.mockResolvedValue({ done: true, status: 'published' });
    const tasks: (() => Promise<void>)[] = [];
    expect(await queueTrackerPublish(IMPORT_ID, (task) => void tasks.push(task))).toBe('inline');
    expect(sent).toHaveLength(0);
    await tasks[0]!();
    expect(chunk).toHaveBeenCalledWith(IMPORT_ID);
  });

  it('sends the event when Inngest is there, and falls back inline when it refuses', async () => {
    process.env.INNGEST_EVENT_KEY = 'key';
    const schedule = vi.fn();
    expect(await queueTrackerPublish(IMPORT_ID, schedule)).toBe('queued');
    expect(sent).toEqual([{ name: TRACKER_PUBLISH_EVENT, data: { importId: IMPORT_ID } }]);
    expect(schedule).not.toHaveBeenCalled();

    sendFails = true;
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await queueTrackerPublish(IMPORT_ID, schedule)).toBe('inline');
    expect(schedule).toHaveBeenCalledTimes(1);
  });

  it('marks an inline publish failed when a step throws, and never throws itself', async () => {
    chunk.mockRejectedValue(new Error('db down'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(runTrackerPublishInline(IMPORT_ID)).resolves.toBeUndefined();
    expect(fail).toHaveBeenCalledWith(IMPORT_ID, expect.any(Error));
  });
});
