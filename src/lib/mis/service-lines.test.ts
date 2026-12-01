import { describe, expect, it } from 'vitest';
import { withStandardLines } from './service-lines';

describe('withStandardLines', () => {
  it('renames matching lines, adds the missing ones and retires other revenue lines, keeping pools', () => {
    const out = withStandardLines([
      { code: 'TA', name: 'TA', kind: 'line', sort: 0 },
      { code: 'BSS', name: 'Business Support Services', kind: 'line', sort: 1 },
      { code: 'Advisory', name: 'Advisory', kind: 'line', sort: 2 },
      { code: 'Corporate', name: 'Corporate', kind: 'overhead_pool', sort: 3 },
    ]);
    expect(out.map((l) => [l.code, l.name, l.kind, l.active, l.added])).toEqual([
      ['BSS', 'Business Support Services', 'line', true, false],
      ['TA', 'Talent Acquisition', 'line', true, false],
      ['RE', 'Real Estate', 'line', true, true],
      ['Consulting', 'Consulting', 'line', true, true],
      ['Advisory', 'Advisory', 'line', false, false],
      ['Corporate', 'Corporate', 'overhead_pool', true, false],
    ]);
  });

  it('matches a saved line by its full name and keeps its code', () => {
    const out = withStandardLines([{ code: 'REAL', name: 'real estate', kind: 'line', sort: 0 }]);
    expect(out.find((l) => l.name === 'Real Estate')).toMatchObject({ code: 'REAL', added: false, active: true });
  });
});
