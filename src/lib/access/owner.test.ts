import { describe, expect, it } from 'vitest';
import { creatableStaffRoles, mayDeleteAccountOfRole } from './owner';

describe('creatableStaffRoles', () => {
  it('lets the super admin create every staff role, developer included', () => {
    expect(creatableStaffRoles('super_admin')).toEqual(['admin', 'manager', 'intern', 'developer']);
  });

  it('lets a firm admin create an admin, a manager and a lead', () => {
    expect(creatableStaffRoles('admin')).toEqual(['admin', 'manager', 'intern']);
  });

  it('lets a manager create leads only, and nobody else create anyone', () => {
    expect(creatableStaffRoles('manager')).toEqual(['intern']);
    expect(creatableStaffRoles('intern')).toEqual([]);
    expect(creatableStaffRoles('client')).toEqual([]);
    expect(creatableStaffRoles(undefined)).toEqual([]);
  });
});

describe('mayDeleteAccountOfRole', () => {
  it.each(['admin', 'super_admin', 'developer'])('lets only the owner delete a %s account', (target) => {
    expect(mayDeleteAccountOfRole('super_admin', target)).toBe(true);
    expect(mayDeleteAccountOfRole('admin', target)).toBe(false);
    expect(mayDeleteAccountOfRole('manager', target)).toBe(false);
  });

  it('lets firm admins delete managers, leads and clients', () => {
    for (const target of ['manager', 'intern', 'client']) {
      expect(mayDeleteAccountOfRole('admin', target)).toBe(true);
      expect(mayDeleteAccountOfRole('super_admin', target)).toBe(true);
    }
  });

  it('lets a manager delete leads only', () => {
    expect(mayDeleteAccountOfRole('manager', 'intern')).toBe(true);
    expect(mayDeleteAccountOfRole('manager', 'manager')).toBe(false);
    expect(mayDeleteAccountOfRole('intern', 'intern')).toBe(false);
  });
});
