import { describe, expect, it } from 'vitest';
import type { ReadValue } from '@/lib/ask/data-router/types';
import { coveredBy, everyTargetCovered, fillTargets } from './fill-targets';

const value = (label: string, text: string, person: string | null = null): ReadValue => ({ label, value: text, page: 1, person, confidence: 1 });

describe('fillTargets', () => {
  it('lists the empty facts a document can answer, and none behind a condition', () => {
    const { keys, people } = fillTargets({});
    expect(people).toBe(1);
    expect(keys).toEqual(expect.arrayContaining(['company.proposed_name_1', 'company.nic_code', 'director.name', 'director.dob', 'filing.spice_srn']));
    // A field with no document behind it, or one that shows only for some directors, is not waited for.
    expect(keys).not.toContain('director.aadhaar');
    expect(keys).not.toContain('director.pan');
    expect(keys).not.toContain('director.mobile');
    // A later filing is never waited for, and a parent's facts only for a subsidiary.
    expect(keys).not.toContain('filing.fcgpr_srn');
    expect(keys).not.toContain('parent.name');
    expect(fillTargets({}, { subsidiary: true }).keys).toEqual(expect.arrayContaining(['parent.name', 'signatory.first_name']));
  });

  it('drops a fact the checklist already holds, and wants a director fact for every director', () => {
    const state = {
      'pre-1': { responses: { proposedName1: 'Acme India Private Limited', directorCount: '3' } },
      'pre-15': { responses: { directors: 'e1', 'directors.e1.firstName': 'Asha', 'directors.e1.dob': '1985-04-03' } },
    };
    const { keys, people } = fillTargets(state);
    expect(keys).not.toContain('company.proposed_name_1');
    expect(people).toBe(3);
    expect(keys).toContain('director.dob');
  });
});

describe('everyTargetCovered', () => {
  it('stops only once every target has a value, a director fact once per director', () => {
    const targets = { keys: ['company.proposed_name_1', 'director.pan'], people: 2 };
    let covered = coveredBy(undefined, [value('Proposed name 1', 'Acme India Private Limited')]);
    expect(everyTargetCovered(targets, covered)).toBe(false);
    covered = coveredBy(covered, [value('PAN', 'ABCDE1234F', 'Asha Rao')]);
    expect(everyTargetCovered(targets, covered)).toBe(false);
    // The same person again does not count twice.
    covered = coveredBy(covered, [value('PAN', 'ABCDE1234F', 'ASHA RAO')]);
    expect(everyTargetCovered(targets, covered)).toBe(false);
    covered = coveredBy(covered, [value('PAN', 'PQRSX6789K', 'Ravi Menon')]);
    expect(everyTargetCovered(targets, covered)).toBe(true);
  });

  it('counts a first and last name toward the whole name, and keeps no names in the stored record', () => {
    const covered = coveredBy(undefined, [value('First name', 'Asha', 'Asha Rao')]);
    expect(everyTargetCovered({ keys: ['director.name'], people: 1 }, covered)).toBe(true);
    expect(JSON.stringify(covered)).not.toMatch(/asha/i);
  });

  it('never stops when nothing was missing to begin with', () => {
    expect(everyTargetCovered({ keys: [], people: 1 }, {})).toBe(false);
    expect(everyTargetCovered(undefined, {})).toBe(false);
  });
});
