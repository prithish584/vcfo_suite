import { describe, expect, it } from 'vitest';
import { engagementsInOwnerScope, hasOwnerScope, ownerScopeSets } from '@/views/compliances/owner-scope';

const e = (id: string, patch: { managerId?: string; adminId?: string; internId?: string; leadIds?: string[] } = {}) => ({
  id,
  adminId: 'admin-x',
  internId: 'lead-x',
  ...patch,
});

describe('owner scope (Mine / Team / All)', () => {
  const roster = [
    e('a', { managerId: 'me', internId: 'lead-1' }),
    e('b', { managerId: 'other', internId: 'lead-2', leadIds: ['lead-1'] }),
    e('c', { managerId: 'other', internId: 'lead-3' }),
    e('d', { adminId: 'me', internId: 'lead-4' }),
  ];

  it('Mine is the clients I manage, a legacy admin owner counting when there is no manager', () => {
    expect([...ownerScopeSets(roster, 'me').mine]).toEqual(['a', 'd']);
  });

  it('Team adds the clients my leads also work on', () => {
    expect([...ownerScopeSets(roster, 'me').team]).toEqual(['a', 'b', 'd']);
  });

  it('narrows the roster, and All keeps it whole', () => {
    const sets = ownerScopeSets(roster, 'me');
    expect(engagementsInOwnerScope(roster, 'mine', sets).map((x) => x.id)).toEqual(['a', 'd']);
    expect(engagementsInOwnerScope(roster, 'all', sets).map((x) => x.id)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('is for managers and admins only', () => {
    expect(['manager', 'admin', 'super_admin'].every(hasOwnerScope)).toBe(true);
    expect(['intern', 'client', undefined].some(hasOwnerScope)).toBe(false);
  });
});
