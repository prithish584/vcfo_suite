import { describe, expect, it } from 'vitest';
import { ACCESS_MODULES, defaultKeysFor } from './catalog';
import { COMPANY_SETUP_EDIT, fillsCompanySetup } from './company-setup';
import { canRoleEditField } from '@/lib/incorporation/pre-inc-direct-flow';

describe('Company setup forms box (Zoho profiles Z2)', () => {
  it('is ticked for the Project lead only by default, so nobody new fills on day one', () => {
    expect(defaultKeysFor('intern')).toContain(COMPANY_SETUP_EDIT);
    expect(defaultKeysFor('manager')).not.toContain(COMPANY_SETUP_EDIT);
    expect(defaultKeysFor('admin')).not.toContain(COMPANY_SETUP_EDIT);
    expect(defaultKeysFor('manager')).toContain('company_setup.view');
    expect(ACCESS_MODULES.find((m) => m.id === 'company_setup')?.actions.create).toBeUndefined();
  });

  it('follows the box for staff, and keeps the old rule when keys are not loaded', () => {
    expect(fillsCompanySetup({ role: 'admin', access: [COMPANY_SETUP_EDIT] })).toBe(true);
    expect(fillsCompanySetup({ role: 'admin', access: [] })).toBe(false);
    expect(fillsCompanySetup({ role: 'intern', access: ['company_setup.view'] })).toBe(false);
    expect(fillsCompanySetup({ role: 'intern' })).toBe(true);
    expect(fillsCompanySetup({ role: 'manager' })).toBe(false);
    expect(fillsCompanySetup({ role: 'super_admin', access: [] })).toBe(true);
    expect(fillsCompanySetup({ role: 'client', access: [COMPANY_SETUP_EDIT] })).toBe(false);
    expect(fillsCompanySetup(null)).toBe(false);
  });

  it('lets a filler write direct-flow fields and keeps every other rule', () => {
    expect(canRoleEditField('admin', 'pre-1', 'proposedName1')).toBe(false);
    expect(canRoleEditField('admin', 'pre-1', 'proposedName1', undefined, true)).toBe(true);
    expect(canRoleEditField('manager', 'pre-1', 'nicCode', undefined, true)).toBe(true);
    expect(canRoleEditField('intern', 'pre-1', 'proposedName1', undefined, false)).toBe(false);
    expect(canRoleEditField('intern', 'pre-1', 'proposedName1')).toBe(true);
    expect(canRoleEditField('client', 'pre-1', 'nicCode', undefined, true)).toBe(false);
  });
});
