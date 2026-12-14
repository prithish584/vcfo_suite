import { describe, expect, it } from 'vitest';
import { defaultKeysFor } from './catalog';
import { APPROVE_KEY, holdsApprove, isApprovalRefusal, NO_APPROVE_BOX, OWN_EDIT, OWN_REQUEST, selfApprovalReason } from './approve';

describe('Approve box (Zoho profiles Z3)', () => {
  it('is ticked for Manager and Admin by default, as today', () => {
    expect(defaultKeysFor('manager')).toContain(APPROVE_KEY);
    expect(defaultKeysFor('admin')).toContain(APPROVE_KEY);
    expect(defaultKeysFor('intern')).not.toContain(APPROVE_KEY);
  });

  it('follows the box, with the old role rule when keys are not loaded', () => {
    expect(holdsApprove({ role: 'manager', access: [APPROVE_KEY] })).toBe(true);
    expect(holdsApprove({ role: 'manager', access: [] })).toBe(false);
    expect(holdsApprove({ role: 'manager' })).toBe(true);
    expect(holdsApprove({ role: 'intern' })).toBe(false);
    expect(holdsApprove({ role: 'super_admin', access: [] })).toBe(true);
    expect(holdsApprove({ role: 'client', access: [APPROVE_KEY] })).toBe(false);
    expect(holdsApprove(null)).toBe(false);
  });

  it('names own work and lets other people approve', () => {
    expect(selfApprovalReason({ approvalRequestedBy: 'a' }, 'a')).toBe(OWN_REQUEST);
    expect(selfApprovalReason({ approvalRequestedBy: 'b', lastEditedBy: 'a' }, 'a')).toBe(OWN_EDIT);
    expect(selfApprovalReason({ approvalRequestedBy: 'b', lastEditedBy: 'c' }, 'a')).toBeNull();
    expect(selfApprovalReason({}, 'a')).toBeNull();
    expect(selfApprovalReason(undefined, 'a')).toBeNull();
    expect(selfApprovalReason({ lastEditedBy: 'a' }, undefined)).toBeNull();
  });

  it('marks its refusals for a 403', () => {
    expect([NO_APPROVE_BOX, OWN_REQUEST, OWN_EDIT].every(isApprovalRefusal)).toBe(true);
    expect(isApprovalRefusal('something else')).toBe(false);
  });
});
