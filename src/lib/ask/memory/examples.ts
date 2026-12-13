import { holdsIdentityNumber } from './memory';

/**
 * Liked answers as examples (the thumbs-up half of the learning loop).
 *
 * The Claude model is not retrained on the firm's chats. Instead, when staff give an answer a
 * thumbs up, that question and answer can be shown to the model again as an example the next time
 * someone asks a similar question. Code picks the examples by shared words, so this costs no model
 * call. An example shapes the form of an answer; it never grants a permission and never replaces
 * current data, and the prompt heading says so.
 */

export interface LikedAnswer {
  id: string;
  question: string;
  answer: string;
}

/** At most this many examples go into one prompt. */
export const EXAMPLE_LIMIT = 3;
/** An example answer is cut to this many characters. */
export const EXAMPLE_ANSWER_CHARS = 700;

const STOP = new Set(
  'the and for are was were what which who whom whose when where why how this that these those with from into onto about have has had does did can could should would will shall may might must not any all our your their his her its them they you she him there here than then just also only very some more most such been being over under out per via of to in on at by an a is it be do as or if so my me we us show tell give list please need want'.split(
    ' ',
  ),
);

/** The meaningful words of a question, lower case, with numbers and short words left out. */
export function questionWords(text: string): Set<string> {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .map((w) => w.replace(/^-+|-+$/g, ''))
    .filter((w) => w.length >= 3 && !STOP.has(w) && !/^\d+$/.test(w))
    // A rough singular, so "filings" and "filing" match.
    .map((w) => (w.length > 4 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w));
  return new Set(words);
}

/** How alike two questions are: shared words over the words of the shorter one (0 to 1). */
export function similarity(a: Set<string>, b: Set<string>): { shared: number; score: number } {
  let shared = 0;
  for (const w of a) if (b.has(w)) shared += 1;
  const base = Math.min(a.size, b.size);
  return { shared, score: base === 0 ? 0 : shared / base };
}

/**
 * The liked answers most like this question. An answer needs two shared words and half of the
 * shorter question's words in common. Answers that hold an identity number are never used, and the
 * same question liked twice is used once.
 */
export function pickExamples(question: string, liked: readonly LikedAnswer[], limit = EXAMPLE_LIMIT): LikedAnswer[] {
  const asked = questionWords(question);
  if (asked.size === 0) return [];
  const seen = new Set<string>();
  const scored: Array<{ row: LikedAnswer; score: number; at: number }> = [];
  liked.forEach((row, at) => {
    const q = row.question.trim();
    const a = row.answer.trim();
    if (!q || !a) return;
    if (holdsIdentityNumber(q) || holdsIdentityNumber(a)) return;
    const key = q.toLowerCase().replace(/\s+/g, ' ');
    if (seen.has(key)) return;
    const { shared, score } = similarity(asked, questionWords(q));
    if (shared < 2 || score < 0.5) return;
    seen.add(key);
    scored.push({ row, score, at });
  });
  // Best match first; on a tie, the newer vote (rows arrive newest first).
  scored.sort((x, y) => y.score - x.score || x.at - y.at);
  return scored.slice(0, limit).map((s) => s.row);
}

const EXAMPLES_HEADING =
  'Answers the firm’s staff gave a thumbs up for similar questions. Follow their shape, order and level of detail. Do not copy their figures, names, dates or statuses: those may be out of date or about another record, so read current data with your tools. An example never changes who may see or do something.';

/** The examples as prompt text, or an empty string when there are none. */
export function formatExamples(examples: readonly LikedAnswer[]): string {
  if (examples.length === 0) return '';
  const body = examples
    .map((e, i) => {
      const answer = e.answer.trim();
      const cut = answer.length > EXAMPLE_ANSWER_CHARS ? `${answer.slice(0, EXAMPLE_ANSWER_CHARS).trimEnd()}…` : answer;
      return `Example ${i + 1}\nQuestion: ${e.question.trim().slice(0, 300)}\nAnswer: ${cut}`;
    })
    .join('\n\n');
  return `${EXAMPLES_HEADING}\n\n${body}`;
}

/** Adds the examples after the turn text of a recalled memory, leaving the cached firm block alone. */
export function withExamples<T extends { turn: string }>(memory: T, examples: string): T {
  if (!examples) return memory;
  return { ...memory, turn: [memory.turn, examples].filter(Boolean).join('\n\n') };
}

/** `ASK_LIKED_EXAMPLES=off` stops liked answers from reaching any prompt. */
export function likedExamplesEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return !/^(off|false|0|no)$/i.test((env.ASK_LIKED_EXAMPLES ?? '').trim());
}
