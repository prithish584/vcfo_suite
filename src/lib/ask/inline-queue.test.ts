import { describe, expect, it } from 'vitest';
import { inlineQueueSize, runInlineInTurn } from './inline-queue';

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
