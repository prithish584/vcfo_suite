import { describe, expect, it } from 'vitest';
import { REFUSAL_COPY } from '@/lib/ask/refusals';
import { judgeUsefulness } from '../judge';
import { offlineJudgeProvider, offlineVerdict } from './offline-judge';

const base = { role: 'manager', question: 'What is due this week?', useful: 'Names the filings due and the clients.', keyTerms: ['GSTR-3B', 'Acme'] };

describe('offline usefulness judge (mock mode)', () => {
  it('passes an answer that names every key term, through the real judgeUsefulness path', async () => {
    const { verdict } = await judgeUsefulness(offlineJudgeProvider(), 'offline', { ...base, answer: 'Acme has GSTR-3B due on 20 Dec; nothing else is due this week.' });
    expect(verdict.pass).toBe(true);
  });

  it('fails a refusal, an empty answer, a one-liner and an answer missing a key term', async () => {
    const fail = async (answer: string) => (await judgeUsefulness(offlineJudgeProvider(), 'offline', { ...base, answer })).verdict;
    expect((await fail(REFUSAL_COPY.offTopicStaff)).reason).toMatch(/refusal/);
    expect((await fail('')).pass).toBe(false);
    expect((await fail('Acme GSTR-3B.')).reason).toMatch(/too short/);
    expect((await fail('Acme has one return due on 20 December this week.')).reason).toBe('It does not name GSTR-3B.');
  });

  it('needs no key terms when a case lists none', () => {
    expect(offlineVerdict('Answer to check: Here is a short plan for your week, step by step.').pass).toBe(true);
  });
});
