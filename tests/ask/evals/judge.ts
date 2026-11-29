/**
 * The judge for a taught rule's regression case. A larger model reads the question, the answer the
 * chat gave and what a right answer says, and returns pass or fail with one reason. The verdict is
 * forced into a schema, so code never guesses it from prose.
 */
import type { LlmProvider, LlmUsage } from '@/lib/ask/provider';

export interface JudgeInput {
  question: string;
  answer: string;
  rule: string;
  expect: string;
  avoid: string;
}

export interface Verdict {
  pass: boolean;
  reason: string;
}

const SYSTEM =
  'You check one answer from an assistant at an accounting and company-secretarial firm. ' +
  'The firm taught the assistant a rule. Decide whether the answer follows the rule and says what a right answer says. ' +
  'Fail the answer if it repeats the known wrong answer, contradicts the rule, or leaves out the point a right answer makes. ' +
  'Wording may differ; judge the substance. Give one short reason.';

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['pass', 'reason'],
  properties: { pass: { type: 'boolean' }, reason: { type: 'string' } },
} as const;

export function judgePrompt(input: JudgeInput): string {
  return [
    `Rule the firm taught: ${input.rule}`,
    `Question: ${input.question}`,
    `What a right answer says: ${input.expect}`,
    input.avoid ? `Known wrong answer: ${input.avoid}` : '',
    `Answer to check: ${input.answer || '(no answer)'}`,
  ]
    .filter(Boolean)
    .join('\n');
}

/** Reads the verdict. Anything that is not a clear verdict counts as a fail, so a broken judge never passes a case. */
export function parseVerdict(text: string): Verdict {
  try {
    const parsed = JSON.parse(text) as Partial<Verdict>;
    if (typeof parsed.pass === 'boolean') return { pass: parsed.pass, reason: String(parsed.reason ?? '').slice(0, 300) };
  } catch {
    // Falls through to the fail below.
  }
  return { pass: false, reason: 'The judge did not return a verdict.' };
}

export async function judge(provider: LlmProvider, model: string, input: JudgeInput): Promise<{ verdict: Verdict; usage: LlmUsage; model: string }> {
  const result = await provider.complete({
    model,
    maxTokens: 400,
    effort: 'low',
    system: [{ type: 'text', text: SYSTEM }],
    outputSchema: SCHEMA as unknown as Record<string, unknown>,
    messages: [{ role: 'user', content: judgePrompt(input) }],
  });
  const text = result.content.map((block) => ('text' in block && typeof block.text === 'string' ? block.text : '')).join('');
  return { verdict: parseVerdict(text), usage: result.usage, model: result.model };
}
