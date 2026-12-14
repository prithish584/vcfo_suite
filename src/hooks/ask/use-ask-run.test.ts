import { describe, expect, it } from 'vitest';
import { isFinalRunError, LOST_CONTACT_MS, runLostContact, shouldRetryRun } from './use-ask-run';

describe('run progress retries', () => {
  it('retries a failed check (a restart or a 502) a few times', () => {
    const gateway = Object.assign(new Error('Could not load the progress.'), { status: 502 });
    expect(shouldRetryRun(0, gateway)).toBe(true);
    expect(shouldRetryRun(3, gateway)).toBe(true);
    expect(shouldRetryRun(4, gateway)).toBe(false);
  });

  it('stops at once when the run is gone or not the caller’s', () => {
    for (const status of [401, 403, 404]) {
      const error = Object.assign(new Error('x'), { status });
      expect(isFinalRunError(error)).toBe(true);
      expect(shouldRetryRun(0, error)).toBe(false);
    }
  });

  it('keeps checking through a server restart, and gives up only after a long silence', () => {
    const gateway = Object.assign(new Error('x'), { status: 502 });
    const lastGood = 1_000_000;
    // Eight minutes of 502s while the server restarts: the panel keeps checking.
    expect(runLostContact({ error: gateway, dataUpdatedAt: lastGood, errorUpdatedAt: lastGood + 8 * 60_000 })).toBe(false);
    expect(runLostContact({ error: gateway, dataUpdatedAt: lastGood, errorUpdatedAt: lastGood + LOST_CONTACT_MS + 1 })).toBe(true);
    // A run that never answered, or that is gone, is given up at once; no error is never lost.
    expect(runLostContact({ error: gateway, dataUpdatedAt: 0, errorUpdatedAt: lastGood })).toBe(true);
    expect(runLostContact({ error: Object.assign(new Error('x'), { status: 404 }), dataUpdatedAt: lastGood, errorUpdatedAt: lastGood + 1 })).toBe(true);
    expect(runLostContact({ error: null, dataUpdatedAt: lastGood, errorUpdatedAt: 0 })).toBe(false);
  });
});
