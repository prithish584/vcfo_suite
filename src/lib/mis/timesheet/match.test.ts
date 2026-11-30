import { describe, expect, it } from 'vitest';
import type { TimesheetRow } from '../model';
import { codeKey, matchTimesheet, nameKey, type MasterEmployee } from './match';

const row = (sourceRow: number, rawName: string, rawCode: string | null = null): TimesheetRow => ({
  sourceRow,
  rawCode,
  rawName,
  gross: 1000,
  timesheetHours: 10,
  hours: {},
});

const master: MasterEmployee[] = [
  { id: 'e1', code: '000101', name: 'Asha Rao', aliases: [] },
  { id: 'e2', code: '000102', name: 'Ravi Kumar', aliases: ['R. Kumar'] },
  { id: 'e3', code: null, name: 'Same Name', aliases: [] },
  { id: 'e4', code: null, name: 'Same  name', aliases: [] },
];

describe('matchTimesheet', () => {
  it('matches by code first, ignoring leading zeros', () => {
    const out = matchTimesheet([row(2, 'Someone Else', '101')], master, [], []);
    expect(out.matched.get(2)).toBe('e1');
  });

  it('then by master name or saved alias, ignoring case, dots and spaces', () => {
    const out = matchTimesheet([row(2, 'asha   RAO'), row(3, 'R Kumar')], master, [], []);
    expect(out.matched.get(2)).toBe('e1');
    expect(out.matched.get(3)).toBe('e2');
  });

  it('lists rows nobody fits, and does not guess between two employees with one name', () => {
    const out = matchTimesheet([row(2, 'New Joiner'), row(3, 'same name')], master, [], []);
    expect(out.unmatched.map((r) => r.rawName)).toEqual(['New Joiner']);
    expect(out.ambiguous.map((r) => r.rawName)).toEqual(['same name']);
    expect(out.matched.size).toBe(0);
  });

  it('lists client columns not yet set up', () => {
    const out = matchTimesheet([], master, ['Client A', 'Client N', 'Client K  Site 1'], ['client a', 'Client K Site 1']);
    expect(out.newColumns).toEqual(['Client N']);
  });
});

describe('keys', () => {
  it('normalises names and codes', () => {
    expect(nameKey(' Dhanya K.  DINESH ')).toBe('dhanya k dinesh');
    expect(codeKey('000003')).toBe('3');
    expect(codeKey('EMP-07')).toBe('emp-07');
  });
});
