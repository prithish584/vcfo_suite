import { describe, expect, it } from 'vitest';
import { isFinalRunError, shouldRetryRun } from './use-ask-run';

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
});
