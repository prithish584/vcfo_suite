import { describe, expect, it } from 'vitest';
import { internKindBox } from '@/components/intern/intern-tones';

describe('internKindBox', () => {
  it('signs a due state with a box and a done item with a tick', () => {
    expect(internKindBox({ kind: 'overdue' })).toBe('overdue');
    expect(internKindBox({ kind: 'filing', isOverdue: true })).toBe('overdue');
    expect(internKindBox({ kind: 'filing', isOverdue: false })).toBe('soon');
    expect(internKindBox({ kind: 'task', isOverdue: true })).toBe('overdue');
    expect(internKindBox({ kind: 'done' })).toBe('done');
  });

  it('leaves the chip for states that say more than the due date', () => {
    expect(internKindBox({ kind: 'task', isOverdue: false })).toBeNull();
    expect(internKindBox({ kind: 'waiting-client' })).toBeNull();
    expect(internKindBox({ kind: 'rejected' })).toBeNull();
    expect(internKindBox({ kind: 'in-progress' })).toBeNull();
  });
});
