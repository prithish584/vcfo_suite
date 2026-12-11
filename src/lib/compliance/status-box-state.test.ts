import { describe, expect, it } from 'vitest';
import { statusBoxHeldBy, statusBoxOfWord } from './status-box-state';

const NOW = new Date('2026-12-11T00:00:00Z');

describe('statusBoxOfWord', () => {
  it('maps done and overdue straight through', () => {
    expect(statusBoxOfWord('Done')).toBe('done');
    expect(statusBoxOfWord('Overdue')).toBe('overdue');
  });
  it('maps Due soon to soon', () => {
    expect(statusBoxOfWord('Due soon')).toBe('soon');
  });
  it('maps a due date within 7 days to soon when the word says not started', () => {
    expect(statusBoxOfWord('Not started', '2026-12-15', NOW)).toBe('soon');
  });
  it('keeps todo when the due date is more than 7 days away', () => {
    expect(statusBoxOfWord('Not started', '2026-12-30', NOW)).toBe('todo');
    expect(statusBoxOfWord('In progress')).toBe('todo');
  });
  it('never turns a done row into soon', () => {
    expect(statusBoxOfWord('Done', '2026-12-12', NOW)).toBe('done');
  });
});

describe('statusBoxHeldBy', () => {
  it('keeps only the words that say who holds the work', () => {
    expect(statusBoxHeldBy('Waiting')).toBe('Waiting');
    expect(statusBoxHeldBy('In progress')).toBe('In progress');
    expect(statusBoxHeldBy('Overdue')).toBeNull();
    expect(statusBoxHeldBy('Not started')).toBeNull();
  });
});
