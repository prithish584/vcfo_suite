import { describe, expect, it } from 'vitest';
import { parseDay, parseMonth, parseStartPhase } from './values';

describe('parseStartPhase', () => {
  it.each([
    ['Incorporation', 'incorporation'],
    ['Inc.', 'incorporation'],
    ['Pre-Incorporation', 'incorporation'],
    ['Registrations', 'registrations'],
    ['reg', 'registrations'],
    ['Post-Incorporation', 'registrations'],
    ['Compliances', 'compliances'],
    ['Compl.', 'compliances'],
    ['Operational Readiness', 'compliances'],
  ])('%s is %s', (text, start) => {
    expect(parseStartPhase(text)).toBe(start);
  });

  it('refuses anything else', () => {
    expect(parseStartPhase('Audit')).toBeNull();
    expect(parseStartPhase('')).toBeNull();
  });
});

describe('parseDay', () => {
  it.each([
    ['2019-03-15', '2019-03-15'],
    ['15-03-2019', '2019-03-15'],
    ['15/03/2019', '2019-03-15'],
    ['15.03.2019', '2019-03-15'],
    ['5/3/19', '2019-03-05'],
    ['15-Mar-2019', '2019-03-15'],
    ['15 March 2019', '2019-03-15'],
    ['1 Sept 2020', '2020-09-01'],
  ])('%s is %s', (text, iso) => {
    expect(parseDay(text)).toEqual({ ok: true, iso });
  });

  it('reads day first when both orders are possible', () => {
    expect(parseDay('03/04/2020')).toEqual({ ok: true, iso: '2020-04-03' });
  });

  it('reads month first only when day first is impossible, and says so', () => {
    expect(parseDay('3/15/2019')).toEqual({ ok: true, iso: '2019-03-15', monthFirst: true });
  });

  it('refuses impossible and unreadable dates', () => {
    expect(parseDay('31-06-2026')).toEqual({ ok: false });
    expect(parseDay('2026-02-30')).toEqual({ ok: false });
    expect(parseDay('15-Mrz-2019')).toEqual({ ok: false });
    expect(parseDay('15-Junk-2019')).toEqual({ ok: false });
    expect(parseDay('soon')).toEqual({ ok: false });
    expect(parseDay('')).toEqual({ ok: false });
  });
});

describe('parseMonth', () => {
  it.each([
    ['Apr 2026', '2026-04-01'],
    ['April 2026', '2026-04-01'],
    ['Apr-26', '2026-04-01'],
    ["Apr'26", '2026-04-01'],
    ['2026-04', '2026-04-01'],
    ['04/2026', '2026-04-01'],
    ['15-04-2026', '2026-04-01'],
    ['2026-04-01', '2026-04-01'],
  ])('%s is %s', (text, iso) => {
    expect(parseMonth(text)).toBe(iso);
  });

  it('refuses a month that does not exist and plain words', () => {
    expect(parseMonth('2026-13')).toBeNull();
    expect(parseMonth('Smarch 2026')).toBeNull();
    expect(parseMonth('next year')).toBeNull();
  });
});
