import { describe, expect, it } from 'vitest';
import { ALL_PORTAL_KEYS, PORTAL_CARDS, normalisePortalKeys, portalCardOn, portalKey } from './client-portal';

describe('the Client role (ONE-APP.md, P6)', () => {
  it('has one key per client Home card', () => {
    expect(ALL_PORTAL_KEYS).toHaveLength(PORTAL_CARDS.length);
    expect(new Set(ALL_PORTAL_KEYS).size).toBe(PORTAL_CARDS.length);
    expect(portalKey('ids')).toBe('portal.ids');
  });

  it('day one: no Client role row means every card is on', () => {
    for (const c of PORTAL_CARDS) expect(portalCardOn(null, c.id)).toBe(true);
  });

  it('a saved role shows only its ticked cards', () => {
    const keys = ['portal.ids', 'portal.messages'];
    expect(portalCardOn(keys, 'ids')).toBe(true);
    expect(portalCardOn(keys, 'timeline')).toBe(false);
    expect(portalCardOn([], 'ids')).toBe(false);
  });

  it('keeps only known keys, once each, in order', () => {
    expect(normalisePortalKeys(['portal.messages', 'mis.view', 'portal.ids', 'portal.ids'])).toEqual(['portal.ids', 'portal.messages']);
    expect(normalisePortalKeys(null)).toEqual([]);
  });
});
