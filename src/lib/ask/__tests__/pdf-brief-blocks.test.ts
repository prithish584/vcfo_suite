import { describe, expect, it } from 'vitest';
import type { AnswerEnvelope } from '@/data/ask/schema';
import { briefBlocks, badgeText, visualBlocks } from '@/lib/ask/pdf-brief-document';
import { statusBriefBlocks } from '@/lib/ask/pdf-status-brief-document';
import { BRIEF_DISCLAIMER } from '@/lib/ask/pdf-brief-types';
import type { StatusBrief } from '@/lib/ask/status-brief';

const answer = (over: Partial<AnswerEnvelope> = {}): AnswerEnvelope => ({ line: 'Part A reserves the name.', citations: [{ id: 'mca', label: 'MCA' }], actions: [], origin: 'reviewed', depth: 'normal', ...over }) as AnswerEnvelope;

describe('brief blocks', () => {
  it('turns stages into a key-value box and adds why, sources and the disclaimer', () => {
    const blocks = briefBlocks([{ title: 'SPICe+ Part A', answer: answer({ why: 'Nothing else can be filed first.', visual: { type: 'flow', stages: [{ label: 'Part A', state: 'here' }, { label: 'Part B', state: 'next', sub: 'After Part A' }] } }) }], 'SBC');
    expect(blocks[0]).toEqual({ type: 'heading', text: 'SPICe+ Part A' });
    expect(blocks).toContainEqual({ type: 'keyValue', items: [{ label: 'Part A', value: 'You are here' }, { label: 'Part B', value: 'Next · After Part A' }] });
    expect(blocks).toContainEqual({ type: 'keyValue', items: [{ label: 'Why it matters to you', value: 'Nothing else can be filed first.' }] });
    expect(blocks).toContainEqual({ type: 'paragraph', text: 'Sources: MCA' });
    expect(blocks.at(-1)).toEqual({ type: 'paragraph', text: BRIEF_DISCLAIMER });
  });

  it('lists steps and names the form', () => {
    expect(visualBlocks({ type: 'steps', items: [{ label: 'File', form: 'INC-32' }, { label: 'Pay' }] } as never)).toEqual([{ type: 'bullets', items: ['File (INC-32)', 'Pay'] }]);
  });

  it('says who reviewed the answer', () => {
    expect(badgeText(answer(), 'SBC')).toBe('Reviewed by SBC');
    expect(badgeText(answer({ origin: 'ai' as never }), 'SBC')).toBe('AI answer · check with your lead');
    expect(badgeText(answer({ draft: true }), 'SBC')).toContain('Not yet reviewed');
  });

  it('draws the status brief with progress as a percentage', () => {
    const brief = { companyName: 'Acme', monthLabel: 'October 2026', phases: [{ label: 'Incorporation', done: 3, total: 4 }], doneThisMonth: [], next: null, upcoming: [{ name: 'GSTR-3B', dueDate: '2026-11-20' }] } as unknown as StatusBrief;
    const blocks = statusBriefBlocks(brief);
    expect(blocks).toContainEqual({ type: 'paragraph', text: 'No steps were completed this month.' });
    expect(blocks).toContainEqual({ type: 'paragraph', text: 'Every checklist step is complete.' });
    const table = blocks.find((b) => b.type === 'table');
    expect(table && 'rows' in table ? table.rows[0] : null).toMatchObject({ phase: 'Incorporation', share: 0.75 });
  });
});
