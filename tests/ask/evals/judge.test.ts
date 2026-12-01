import { describe, expect, it } from 'vitest';
import type { LlmProvider, LlmRequest } from '@/lib/ask/provider';
import { judgePrompt, judgeUsefulness, parseVerdict, usefulnessPrompt } from './judge';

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

describe('judgeUsefulness (ask-general 3.7)', () => {
  const input = { role: 'intern', question: 'GST on 2,50,000 at 18%?', answer: 'GST is ₹45,000, so the total is ₹2,95,000.', useful: 'Gives the GST amount and the total.', keyTerms: ['45,000'] };

  it('puts the role, question, what a useful answer covers, the key terms and the answer in the prompt', () => {
    const prompt = usefulnessPrompt(input);
    expect(prompt.split('\n')).toEqual([
      'Asked by: intern',
      'Question: GST on 2,50,000 at 18%?',
      'What a useful answer covers: Gives the GST amount and the total.',
      'Key terms: 45,000',
      'Answer to check: GST is ₹45,000, so the total is ₹2,95,000.',
    ]);
    expect(usefulnessPrompt({ ...input, keyTerms: [], answer: '' })).not.toContain('Key terms');
    expect(usefulnessPrompt({ ...input, answer: '' })).toContain('Answer to check: (no answer)');
  });

  it('asks the judge model with a forced schema and reads its verdict; prose is a fail', async () => {
    const calls: LlmRequest[] = [];
    const reply = (text: string): LlmProvider => ({
      name: 'scripted-judge',
      async complete(req) {
        calls.push(req);
        return { model: 'judge', stopReason: 'end_turn', usage: { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 }, content: [{ type: 'text', text } as never] };
      },
    });
    const pass = await judgeUsefulness(reply('{"pass":true,"reason":"Gives both."}'), 'sonnet', input);
    expect(pass.verdict).toEqual({ pass: true, reason: 'Gives both.' });
    expect(calls[0]!.outputSchema).toMatchObject({ required: ['pass', 'reason'] });
    expect(calls[0]!.messages[0]!.content).toBe(usefulnessPrompt(input));
    expect((await judgeUsefulness(reply('Looks useful.'), 'sonnet', input)).verdict.pass).toBe(false);
  });
});

