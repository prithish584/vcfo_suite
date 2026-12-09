import { describe, expect, it, vi } from 'vitest';

vi.mock('@/db/client', () => ({ db: {} }));
const { actorContextOf } = await import('./actor-context');

/** A background run acts as the person who started it, as the request guard would see them now. */

const person = { id: 'p1', email: 'asha@x.test', name: ' Asha ', role: 'manager', internId: null, clientId: null, status: 'active' };

describe('actorContextOf', () => {
  it('builds the context of an active person', () => {
    expect(actorContextOf(person)).toEqual({ userId: 'p1', email: 'asha@x.test', name: 'Asha', role: 'manager', internId: undefined, clientId: undefined });
    expect(actorContextOf({ ...person, role: 'intern', internId: 'i-1' })).toMatchObject({ role: 'intern', internId: 'i-1' });
  });

  it('refuses whom the request guard would refuse', () => {
    expect(actorContextOf({ ...person, status: 'disabled' })).toBeNull();
    expect(actorContextOf({ ...person, role: 'robot' })).toBeNull();
    expect(actorContextOf({ ...person, role: 'developer' })).toBeNull();
    expect(actorContextOf({ ...person, role: 'partner' })).toBeNull();
    expect(actorContextOf({ ...person, role: 'intern', internId: ' ' })).toBeNull();
  });
});
