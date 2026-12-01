import { describe, expect, it } from 'vitest';
import { chatScope, isStaffRole, readsFirmWide, STAFF_ROLES } from './auth';

describe('STAFF_ROLES and isStaffRole', () => {
  it('lists the four firm roles and nothing else', () => {
    expect([...STAFF_ROLES]).toEqual(['super_admin', 'admin', 'manager', 'intern']);
    for (const role of ['client', 'developer', 'partner', undefined]) expect(isStaffRole(role)).toBe(false);
  });
});

describe('chatScope (loop/DECISIONS.md #8)', () => {
  it.each(['super_admin', 'admin', 'manager', 'intern'] as const)('marks a %s context for firm-wide chat reads', (role) => {
    const ctx = { userId: 'u1', role, internId: 'i1' };
    const scoped = chatScope(ctx);
    expect(scoped).toEqual({ ...ctx, chat: true });
    expect(readsFirmWide(scoped)).toBe(true);
    // The person's own context is a separate object and keeps its scope.
    expect(ctx).not.toHaveProperty('chat');
  });

  it('leaves a client, developer or partner context unchanged and scoped', () => {
    for (const role of ['client', 'developer', 'partner'] as const) {
      const ctx = { userId: 'u1', role };
      expect(chatScope(ctx)).toBe(ctx);
      expect(readsFirmWide(chatScope(ctx))).toBe(false);
      // Even a hand-set flag does not widen a non-staff role.
      expect(readsFirmWide({ role, chat: true })).toBe(false);
    }
  });

  it('outside chat only firm admins read firm-wide', () => {
    expect(readsFirmWide({ role: 'admin' })).toBe(true);
    expect(readsFirmWide({ role: 'super_admin' })).toBe(true);
    expect(readsFirmWide({ role: 'manager' })).toBe(false);
    expect(readsFirmWide({ role: 'intern' })).toBe(false);
  });
});
