import { describe, expect, it } from 'vitest';
import { EXAMPLE_ANSWER_CHARS, formatExamples, likedExamplesEnabled, pickExamples, questionWords, withExamples, type LikedAnswer } from './examples';

const liked = (id: string, question: string, answer = `Answer to ${question}`): LikedAnswer => ({ id, question, answer });

describe('questionWords', () => {
  it('drops short words, stop words and numbers, and folds plurals', () => {
    expect([...questionWords('What are the GST filings due in 2026?')].sort()).toEqual(['due', 'filing', 'gst']);
  });
});

describe('pickExamples', () => {
  it('picks the liked answers whose question shares enough words', () => {
    const rows = [liked('a', 'Which GST filings are due this month?'), liked('b', 'Who is the director of Acme?'), liked('c', 'List the overdue ROC filings')];
    expect(pickExamples('Show GST filings due this month for all clients', rows).map((r) => r.id)).toEqual(['a']);
  });

  it('needs two shared words, so one common word is not enough', () => {
    expect(pickExamples('GST registration steps', [liked('a', 'GST return penalty')])).toEqual([]);
  });

  it('never uses an answer that holds an identity number', () => {
    const rows = [liked('a', 'What is the PAN of the director?', 'The PAN is ABCDE1234F.'), liked('b', 'What is the PAN rule for the director?', 'Ask the director for a copy.')];
    expect(pickExamples('PAN of the director', rows).map((r) => r.id)).toEqual(['b']);
  });

  it('uses the same question once and keeps at most three, newest first on a tie', () => {
    const rows = [
      liked('n1', 'GST filings due this month'),
      liked('n2', 'gst filings due this month'),
      liked('n3', 'GST filings due this month for Acme'),
      liked('n4', 'GST filings due this month for Kaveri'),
      liked('n5', 'GST filings due this month for Nilgiri'),
    ];
    const picked = pickExamples('GST filings due this month', rows);
    expect(picked).toHaveLength(3);
    expect(picked[0]!.id).toBe('n1');
    expect(picked.map((r) => r.id)).not.toContain('n2');
  });

  it('returns nothing for an empty question or empty rows', () => {
    expect(pickExamples('   ', [liked('a', 'GST filings due')])).toEqual([]);
    expect(pickExamples('GST filings due', [{ id: 'a', question: 'GST filings due', answer: ' ' }])).toEqual([]);
  });
});

describe('formatExamples', () => {
  it('is empty with no examples', () => {
    expect(formatExamples([])).toBe('');
  });

  it('says the examples guide shape only, and cuts long answers', () => {
    const text = formatExamples([liked('a', 'GST filings due', 'x'.repeat(EXAMPLE_ANSWER_CHARS + 50))]);
    expect(text).toMatch(/thumbs up/);
    expect(text).toMatch(/Do not copy their figures/);
    expect(text).toMatch(/never changes who may see or do something/);
    expect(text).toContain('Question: GST filings due');
    expect(text).toContain('…');
    expect(text.length).toBeLessThan(EXAMPLE_ANSWER_CHARS + 600);
  });
});

describe('withExamples', () => {
  it('adds the examples after the turn text and leaves the cached block alone', () => {
    const memory = { stable: 'firm rules', turn: 'my notes', ids: [], firmVersion: 'v' };
    const out = withExamples(memory, 'EXAMPLES');
    expect(out.stable).toBe('firm rules');
    expect(out.turn).toBe('my notes\n\nEXAMPLES');
    expect(withExamples(memory, '')).toBe(memory);
    expect(withExamples({ ...memory, turn: '' }, 'EXAMPLES').turn).toBe('EXAMPLES');
  });
});

describe('likedExamplesEnabled', () => {
  it('is on unless ASK_LIKED_EXAMPLES says off', () => {
    expect(likedExamplesEnabled({})).toBe(true);
    expect(likedExamplesEnabled({ ASK_LIKED_EXAMPLES: 'off' })).toBe(false);
    expect(likedExamplesEnabled({ ASK_LIKED_EXAMPLES: 'false' })).toBe(false);
    expect(likedExamplesEnabled({ ASK_LIKED_EXAMPLES: 'on' })).toBe(true);
  });
});
