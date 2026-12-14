import { describe, expect, it } from 'vitest';
import { clampLift, sideFor } from './use-ask-launcher-position';

describe('Ask VCFO launcher position', () => {
  it('snaps to the nearer half of the window', () => {
    expect(sideFor(100, 1200)).toBe('left');
    expect(sideFor(900, 1200)).toBe('right');
  });

  it('keeps the launcher inside the window, with room at the top', () => {
    expect(clampLift(-30, 48, 800)).toBe(0);
    expect(clampLift(300, 48, 800)).toBe(300);
    expect(clampLift(5000, 48, 800)).toBe(800 - 48 - 64);
    expect(clampLift(100, 48, 60)).toBe(0);
  });
});
