import { describe, expect, it } from 'vitest';
import { statusTone, toneColor, toneSoft } from './status';
import { COLOR } from './tokens';

describe('doc-kit status', () => {
  it.each([
    ['filed', 'positive'],
    ['Filed on time', 'positive'],
    ['Filed late', 'warning'],
    ['Received', 'positive'],
    ['PAID', 'positive'],
    ['due-soon', 'warning'],
    ['Due soon', 'warning'],
    ['today', 'warning'],
    ['overdue', 'danger'],
    ['Late', 'danger'],
    ['pending', 'muted'],
    ['upcoming', 'muted'],
    ['something else', 'muted'],
    [null, 'muted'],
  ])('maps %s to %s', (word, tone) => {
    expect(statusTone(word)).toBe(tone);
  });

  it('gives the token colours', () => {
    expect(toneColor('danger')).toBe(COLOR.danger);
    expect(toneSoft('positive')).toBe(COLOR.positiveSoft);
  });
});
