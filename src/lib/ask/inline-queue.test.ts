import { afterEach, describe, expect, it, vi } from 'vitest';
import { inlineQueueSize, runInlineInTurn, startHeartbeat } from './inline-queue';

afterEach(() => vi.useRealTimers());

describe('startHeartbeat', () => {
  it('beats at once, then on every interval, until stopped', async () => {
    vi.useFakeTimers();
    const beat = vi.fn(async () => true);
    const heart = startHeartbeat(beat, 1_000);
    await heart.ready;
    expect(beat).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(beat).toHaveBeenCalledTimes(4);
    heart.stop();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(beat).toHaveBeenCalledTimes(4);
  });

  it('stops by itself once the run no longer works, and survives a failed beat', async () => {
    vi.useFakeTimers();
    const answers: Array<boolean | Error> = [new Error('db down'), true, false];
    const beat = vi.fn(async () => {
      const next = answers.shift() ?? true;
      if (next instanceof Error) throw next;
      return next;
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await startHeartbeat(beat, 1_000).ready;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(beat).toHaveBeenCalledTimes(3);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
});

describe('runInlineInTurn', () => {
  it('runs work for the same person one at a time, in order', async () => {
    const order: string[] = [];
    let release!: () => void;
    const first = runInlineInTurn('drop:u1', async () => {
      order.push('first start');
      await new Promise<void>((r) => (release = r));
      order.push('first end');
    });
    const second = runInlineInTurn('drop:u1', async () => {
      order.push('second');
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(order).toEqual(['first start']);
    release();
    await Promise.all([first, second]);
    expect(order).toEqual(['first start', 'first end', 'second']);
  });

  it('does not make another person wait, and a failure does not block the next run', async () => {
    const failed = runInlineInTurn('drop:u2', async () => {
      throw new Error('boom');
    });
    const other = runInlineInTurn('drop:u3', async () => 'u3');
    await expect(failed).rejects.toThrow('boom');
    await expect(runInlineInTurn('drop:u2', async () => 'after')).resolves.toBe('after');
    await expect(other).resolves.toBe('u3');
    await new Promise((r) => setTimeout(r, 0));
    expect(inlineQueueSize()).toBe(0);
  });
});
