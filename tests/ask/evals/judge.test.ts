import { describe, expect, it } from 'vitest';
import { judgePrompt, parseVerdict } from './judge';

describe('parseVerdict', () => {
  it('reads a pass and a fail', () => {
    expect(parseVerdict('{"pass":true,"reason":"Says the 11th."}')).toEqual({ pass: true, reason: 'Says the 11th.' });
    expect(parseVerdict('{"pass":false,"reason":"Says the 20th."}').pass).toBe(false);
  });

  it('fails a case when the judge returns no verdict', () => {
    expect(parseVerdict('It looks fine to me.').pass).toBe(false);
    expect(parseVerdict('{"reason":"ok"}').pass).toBe(false);
  });
});

describe('judgePrompt', () => {
  it('leaves the wrong answer out when none is known', () => {
    const prompt = judgePrompt({ question: 'Q', answer: 'A', rule: 'R', expect: 'E', avoid: '' });
    expect(prompt).not.toContain('Known wrong answer');
    expect(prompt).toContain('Answer to check: A');
  });
});
