import { describe, expect, it } from 'vitest';
import { nameWords, personMatch, samePerson, splitFullName } from './person-name';

describe('person names', () => {
  it('leaves titles out of a name', () => {
    expect(nameWords('Mr. John Warden')).toEqual(['john', 'warden']);
    expect(nameWords('Shri. Ravi Kumar')).toEqual(['ravi', 'kumar']);
    expect(splitFullName('Mr. John Warden')).toEqual({ first: 'John', middle: '', last: 'Warden' });
    expect(splitFullName('Dr. Asha K Rao')).toEqual({ first: 'Asha', middle: 'K', last: 'Rao' });
  });

  it('is sure for the same name in another case, order or with a title', () => {
    expect(personMatch('MR JOHN WARDEN', 'John Warden')).toBe('same');
    expect(personMatch('Warden John', 'John Warden')).toBe('same');
    expect(personMatch('Asha K Rao', 'Smt. Asha Rao')).toBe('same');
    expect(samePerson('Mr. John Warden', 'john warden')).toBe(true);
  });

  it('is only likely for part of a name or an initial', () => {
    expect(personMatch('Mr. John', 'John Warden')).toBe('likely');
    expect(personMatch('Mr. Warden', 'John Warden')).toBe('likely');
    expect(personMatch('J. Warden', 'John Warden')).toBe('likely');
    expect(personMatch('WARDEN JOHN MICHAEL', 'John Warden')).toBe('likely');
    expect(samePerson('Mr. John', 'John Warden')).toBe(false);
  });

  it('keeps different people apart', () => {
    expect(personMatch('John Smith', 'John Warden')).toBe('no');
    expect(personMatch('Mr.', 'John Warden')).toBe('no');
    expect(personMatch('', 'John Warden')).toBe('no');
  });
});
