import { describe, expect, it } from 'vitest';
import { auditAccessLine } from './audit-log';
import { describeBoxChange } from '@/lib/access/catalog';

describe('auditAccessLine (Zoho profiles, Z5)', () => {
  it('names the box, how it opened and the profile', () => {
    expect(auditAccessLine({ access: { box: 'growth.edit', byBox: true, profile: 'Project lead plus' } })).toBe(
      'Growth: Edit box (given on the profile, not by the role) · profile Project lead plus',
    );
    expect(auditAccessLine({ access: { box: 'announcements.edit', byBox: false } })).toBe('Announcements: Edit box');
    expect(auditAccessLine({ access: { profile: 'Manager' } })).toBe('profile Manager');
  });

  it('is empty when the row has no access record', () => {
    expect(auditAccessLine(null)).toBeNull();
    expect(auditAccessLine({ a: 1 })).toBeNull();
    expect(auditAccessLine({ access: 'x' })).toBeNull();
  });
});

describe('describeBoxChange (Z5)', () => {
  it('says which boxes were given and taken, by module', () => {
    expect(describeBoxChange(['growth.view', 'growth.edit'], ['announcements.edit'])).toBe(
      'gave Growth: View, Edit; took Announcements: Edit',
    );
    expect(describeBoxChange([], [])).toBe('');
  });
});
