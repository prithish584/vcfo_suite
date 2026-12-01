/**
 * The judge used in mock mode (DECISIONS #11, C5 (a)): a provider that answers the usefulness judge's
 * prompt by rule instead of by model, so the gate runs the real `judgeUsefulness` path (prompt, forced
 * schema, `parseVerdict`) with no keys. It passes an answer that is not a refusal, has at least
 * `MIN_WORDS` words and names every key term. It is a floor, not a model's opinion: the live judge
 * (`ASK_EVAL_LIVE=true`) is what the owner reads at M5.
 */
import type { LlmProvider } from '@/lib/ask/provider';
import { isRefusal } from './score';

const MIN_WORDS = 6;

const field = (prompt: string, name: string) => prompt.split('\n').find((line) => line.startsWith(`${name}: `))?.slice(name.length + 2) ?? '';

export function offlineVerdict(prompt: string): { pass: boolean; reason: string } {
  const answer = field(prompt, 'Answer to check');
  if (!answer || answer === '(no answer)') return { pass: false, reason: 'No answer.' };
  if (isRefusal({ line: answer, origin: 'generated', path: null })) return { pass: false, reason: 'The answer is a refusal.' };
  if (answer.split(/\s+/).filter(Boolean).length < MIN_WORDS) return { pass: false, reason: 'The answer is too short to help.' };
  const terms = field(prompt, 'Key terms')
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
  const missing = terms.filter((term) => !answer.toLowerCase().includes(term.toLowerCase()));
  if (missing.length > 0) return { pass: false, reason: `It does not name ${missing.join(', ')}.` };
  return { pass: true, reason: 'Answers the question and names the key terms.' };
}

export function offlineJudgeProvider(): LlmProvider {
  return {
    name: 'offline-judge',
    async complete(req) {
      const prompt = req.messages.map((m) => (typeof m.content === 'string' ? m.content : '')).join('\n');
      return {
        model: 'offline-judge',
        stopReason: 'end_turn',
        usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
        content: [{ type: 'text', text: JSON.stringify(offlineVerdict(prompt)) } as never],
      };
    },
  };
}
