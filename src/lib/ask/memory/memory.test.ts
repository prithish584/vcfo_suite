import { describe, expect, it } from 'vitest';
import { draftFromEdit, fieldAbout, draftFromVote, draftMemory, formatMemoriesForPrompt, MEMORY_LIMITS, memoryCommandFrom, memoryKey, teachingFrom, type PromptMemory } from './memory';

describe('draftMemory', () => {
  it('refuses a sentence that holds a PAN', () => {
    expect(draftMemory('The director PAN is ABCDE1234F')).toEqual({ ok: false, reason: 'identity_number' });
  });

  it('refuses an empty sentence', () => {
    expect(draftMemory('  ')).toEqual({ ok: false, reason: 'empty' });
  });

  it('gives the same key to the same sentence whatever the spacing and case', () => {
    expect(memoryKey('Use  dd MMM yyyy dates')).toBe(memoryKey('use dd mmm yyyy dates '));
  });
});

describe('draftFromEdit', () => {
  it('keeps the person in a row label out of the memory', () => {
    const draft = draftFromEdit({ label: 'Director 3 (new: Ravi Menon) · Director first name', modelValue: 'Ravi', rightValue: 'Ravindra', sensitive: false });
    expect(draft.ok).toBe(true);
    if (!draft.ok) return;
    expect(draft.value.about).toBe('Director 3 · Director first name');
    expect(draft.value.text).not.toMatch(/Menon|new:/);
  });
  it('drops the label part that names a value, keeping the field after the last dot', () => {
    expect(fieldAbout('Ravi Menon · Director email', ['Ravi Menon', 'x'])).toBe('Director email');
    expect(fieldAbout('Registered office city', ['Chennai', 'Coimbatore'])).toBe('Registered office city');
    expect(fieldAbout('Ravi Menon', ['Ravi Menon', 'R Menon'])).toBe('this field');
  });

  it('keeps the wrong and the right value of an ordinary field', () => {
    const draft = draftFromEdit({ label: 'Registered office city', modelValue: 'Chennai', rightValue: 'Coimbatore', sensitive: false });
    expect(draft).toMatchObject({ ok: true, value: { wrong: 'Chennai', right: 'Coimbatore', about: 'Registered office city' } });
  });

  it('keeps no value of a sensitive field', () => {
    const draft = draftFromEdit({ label: 'Director PAN', modelValue: 'ABCDE1234F', rightValue: 'ABCDE1234G', sensitive: true });
    expect(draft.ok).toBe(true);
    expect(JSON.stringify(draft)).not.toContain('ABCDE');
  });

  it('keeps no value when an identity number sits in a field that is not marked sensitive', () => {
    const draft = draftFromEdit({ label: 'Notes', modelValue: 'PAN ABCDE1234F', rightValue: 'none', sensitive: false });
    expect(JSON.stringify(draft)).not.toContain('ABCDE');
  });

  it('proposes nothing when the value did not change', () => {
    expect(draftFromEdit({ label: 'City', modelValue: 'Pune', rightValue: 'Pune', sensitive: false }).ok).toBe(false);
  });
});

describe('draftFromVote', () => {
  it('needs a reason', () => {
    expect(draftFromVote({ question: 'When is GSTR-1 due?', answer: 'The 20th.', reason: '' }).ok).toBe(false);
  });

  it('joins the question and the reason', () => {
    const draft = draftFromVote({ question: 'When is GSTR-1 due?', answer: 'The 20th.', reason: 'It is the 11th for monthly filers.' });
    expect(draft).toMatchObject({ ok: true, value: { text: 'When asked "When is GSTR-1 due?": It is the 11th for monthly filers.' } });
  });
});

describe('formatMemoriesForPrompt', () => {
  const row = (id: string, scope: PromptMemory['scope'], text: string): PromptMemory => ({ id, kind: 'rule', scope, text });

  it('names the specialist over its playbook, after the cached firm block', () => {
    const out = formatMemoriesForPrompt([row('1', 'firm', 'Say lakh.'), row('2', 'agent', 'Check the ITC ledger first.')], { agentName: 'GSTR-3B Agent' });
    expect(out.stable).not.toContain('ITC ledger');
    expect(out.turn).toContain('Your playbook as the GSTR-3B Agent');
    expect(out.turn).toContain('- Check the ITC ledger first.');
    expect(formatMemoriesForPrompt([row('2', 'agent', 'Check the ITC ledger first.')]).turn).toContain('Rules for this kind of work');
  });

  it('puts firm rules in the stable part and the rest in the turn part', () => {
    const out = formatMemoriesForPrompt([row('1', 'firm', 'Say lakh, not hundred thousand.'), row('2', 'me', 'Short answers.'), row('3', 'project', 'The client is a Section 8 company.')]);
    expect(out.stable).toContain('Say lakh');
    expect(out.stable).not.toContain('Short answers');
    expect(out.turn).toContain('Short answers');
    expect(out.turn).toContain('Section 8');
    expect(out.ids).toEqual(['1', '3', '2']);
  });

  it('is empty when there is nothing to say', () => {
    expect(formatMemoriesForPrompt([])).toEqual({ stable: '', turn: '', ids: [], firmVersion: '' });
  });

  it('marks the firm rules, and the mark changes when a rule does', () => {
    const one = formatMemoriesForPrompt([row('1', 'firm', 'Say lakh.')]).firmVersion;
    expect(one).toHaveLength(12);
    expect(formatMemoriesForPrompt([row('1', 'firm', 'Say lakh.'), row('2', 'me', 'Short.')]).firmVersion).toBe(one);
    expect(formatMemoriesForPrompt([row('1', 'firm', 'Say crore.')]).firmVersion).not.toBe(one);
  });

  it('stops at the limit for a scope', () => {
    const many = Array.from({ length: MEMORY_LIMITS.me + 5 }, (_, i) => row(`m${i}`, 'me', `Note ${i}`));
    expect(formatMemoriesForPrompt(many).ids).toHaveLength(MEMORY_LIMITS.me);
  });
});

describe('teachingFrom', () => {
  it('reads a personal preference', () => {
    expect(teachingFrom('Remember that I want dates as 5 Dec 2026')).toEqual({ text: 'I want dates as 5 Dec 2026', scope: 'me' });
  });

  it('keeps always and never in the rule', () => {
    expect(teachingFrom('never call the client a customer, for the whole firm')).toEqual({ text: 'Never call the client a customer', scope: 'firm' });
    expect(teachingFrom('Remember that for everyone amounts are shown in lakh')?.text).toBe('Amounts are shown in lakh');
  });

  it('reads a project note', () => {
    expect(teachingFrom('Note that for this client the year ends in December')?.scope).toBe('project');
  });

  it('ignores talk that only starts like a rule', () => {
    expect(teachingFrom('Never mind')).toBeNull();
    expect(teachingFrom('Always wondered what a DIN is')).toBeNull();
  });

  it('ignores a question and an ordinary message', () => {
    expect(teachingFrom('Always file GSTR-1 first?')).toBeNull();
    expect(teachingFrom('What is overdue?')).toBeNull();
  });
});

describe('memoryCommandFrom', () => {
  it('reads a request to see the notes', () => {
    expect(memoryCommandFrom('What do you remember about me?')).toEqual({ kind: 'list' });
    expect(memoryCommandFrom('show my notes')).toEqual({ kind: 'list' });
  });

  it('reads a request to forget one note or all of them', () => {
    expect(memoryCommandFrom('forget 2')).toEqual({ kind: 'forget', which: 2 });
    expect(memoryCommandFrom('Forget everything.')).toEqual({ kind: 'forget', which: 'all' });
  });

  it('leaves an ordinary question alone', () => {
    expect(memoryCommandFrom('What do I need to remember when filing DIR-3 KYC for a foreign director with no DSC?')).toBeNull();
    expect(memoryCommandFrom('Did the client forget to send the PAN?')).toBeNull();
  });
});
