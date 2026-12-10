import { describe, expect, it, vi } from 'vitest';

vi.mock('@/auth/guards', () => ({ requireAnyRole: vi.fn() }));

/**
 * LB-03: the "I will type it on the portal" keys come from the client and reach the broker, which
 * walks them through the profile. Start refuses a key that names the prototype (400) and sends
 * on only the keys of the recipe's own fields.
 */

const { sessionHostsFor, startLiveSessionSchema, typeOnPortalForRecipe } = await import('./start');
const { getRecipe } = await import('@/lib/assist-agents/registry');

const base = { engagementId: 'eng-1', taskId: 'spice-a', portalLoginLabel: 'login-1', approved: [] };

describe('typeOnPortal keys at start (LB-03)', () => {
  it('refuses prototype names and odd shapes in the request schema', () => {
    for (const key of ['__proto__.hasOwnProperty', 'constructor.prototype.toString', 'company.__proto__', 'company[__proto__]', 'a..b', 'a b']) {
      expect(startLiveSessionSchema.safeParse({ ...base, typeOnPortal: [key] }).success).toBe(false);
    }
    expect(startLiveSessionSchema.safeParse({ ...base, typeOnPortal: ['company.nicCode', 'directors[0].din', 'director.1.din'] }).success).toBe(true);
  });

  it('keeps only the keys of the recipe fields, including a repeating field entry', () => {
    const recipe = getRecipe('spice-a')!;
    const out = typeOnPortalForRecipe(recipe, ['company.nicCode', 'company.name', 'unknown.key']);
    expect(out).toEqual({ ok: true, keys: ['company.nicCode'] });
    const partB = getRecipe('spice-b')!;
    const each = partB.fields.find((f) => f.key.includes('{i}'))!;
    const concrete = each.key.replace('{i}', '1');
    expect(typeOnPortalForRecipe(partB, [concrete])).toEqual({ ok: true, keys: [concrete] });
  });

  it('refuses a prototype key even when start is called without the schema', () => {
    const recipe = getRecipe('spice-a')!;
    expect(typeOnPortalForRecipe(recipe, ['__proto__.hasOwnProperty'])).toEqual({ ok: false });
  });
});

describe('session hosts sent to the broker (LB-02)', () => {
  it('sends the pack hosts for a live start and only the mock host for practice', () => {
    const gst = { hosts: ['www.gst.gov.in', 'reg.gst.gov.in', '*.gst.gov.in'] };
    expect(sessionHostsFor('www.gst.gov.in', gst)).toEqual(['www.gst.gov.in', 'reg.gst.gov.in']);
    expect(sessionHostsFor('127.0.0.1', gst)).toEqual(['127.0.0.1']);
    expect(sessionHostsFor('127.0.0.1', null)).toEqual(['127.0.0.1']);
  });
});
