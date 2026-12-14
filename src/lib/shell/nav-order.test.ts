import { describe, expect, it } from 'vitest';
import {
  applyNavOrder,
  cleanNavOrder,
  isDefaultNavOrder,
  mergeNavOrder,
  moveNavKey,
  orderSectionedEntries,
  NAV_ORDER_MAX_KEYS,
} from './nav-order';

const DEFAULT = ['today', 'work', 'clients', 'people', 'mail'];

describe('applyNavOrder', () => {
  it('keeps the default order when nothing is saved', () => {
    expect(applyNavOrder(DEFAULT, null)).toEqual(DEFAULT);
    expect(applyNavOrder(DEFAULT, [])).toEqual(DEFAULT);
  });

  it('follows the saved order', () => {
    expect(applyNavOrder(DEFAULT, ['mail', 'today', 'work', 'clients', 'people'])).toEqual(['mail', 'today', 'work', 'clients', 'people']);
  });

  it('ignores saved rows that are not on the sidebar any more', () => {
    expect(applyNavOrder(DEFAULT, ['gone', 'mail', 'today', 'work', 'clients', 'people'])).toEqual([
      'mail',
      'today',
      'work',
      'clients',
      'people',
    ]);
  });

  it('puts a row the person never placed right after the row it follows by default', () => {
    // "people" is new: by default it follows "clients", so it goes after "clients".
    expect(applyNavOrder(DEFAULT, ['mail', 'clients', 'today', 'work'])).toEqual(['mail', 'clients', 'people', 'today', 'work']);
  });

  it('puts a new first row first', () => {
    expect(applyNavOrder(DEFAULT, ['work', 'mail', 'clients', 'people'])).toEqual(['today', 'work', 'mail', 'clients', 'people']);
  });
});

describe('moveNavKey', () => {
  it('moves a row down and up', () => {
    expect(moveNavKey(DEFAULT, 'today', 'clients')).toEqual(['work', 'clients', 'today', 'people', 'mail']);
    expect(moveNavKey(DEFAULT, 'mail', 'work')).toEqual(['today', 'mail', 'work', 'clients', 'people']);
  });

  it('changes nothing for an unknown row', () => {
    expect(moveNavKey(DEFAULT, 'x', 'work')).toEqual(DEFAULT);
  });
});

describe('mergeNavOrder', () => {
  it('keeps a hidden row where the person put it', () => {
    // "people" is hidden for now; it followed "mail" in the saved order.
    const previous = ['mail', 'people', 'today', 'work', 'clients'];
    const visible = ['today', 'mail', 'work', 'clients'];
    expect(mergeNavOrder(previous, visible)).toEqual(['today', 'mail', 'people', 'work', 'clients']);
  });

  it('is the visible order when nothing was saved', () => {
    expect(mergeNavOrder(null, ['b', 'a'])).toEqual(['b', 'a']);
  });
});

describe('cleanNavOrder', () => {
  it('drops bad keys and repeats', () => {
    expect(cleanNavOrder(['a', 1, '', 'a', 'b'])).toEqual(['a', 'b']);
    expect(cleanNavOrder('a')).toBeNull();
    expect(cleanNavOrder([])).toBeNull();
  });

  it('caps the number of keys', () => {
    const many = Array.from({ length: NAV_ORDER_MAX_KEYS + 10 }, (_, i) => `k${i}`);
    expect(cleanNavOrder(many)).toHaveLength(NAV_ORDER_MAX_KEYS);
  });
});

describe('isDefaultNavOrder', () => {
  it('tells a changed order from the default', () => {
    expect(isDefaultNavOrder(DEFAULT, null)).toBe(true);
    expect(isDefaultNavOrder(DEFAULT, DEFAULT)).toBe(true);
    expect(isDefaultNavOrder(DEFAULT, ['work', 'today'])).toBe(false);
  });
});

describe('orderSectionedEntries', () => {
  const entries = ['today', 'work', 'mail', '|', 'analytics', 'audit'];
  const keyOf = (e: string) => (e === '|' ? null : e);

  it('keeps the break while the sections stay apart', () => {
    expect(orderSectionedEntries(entries, keyOf, ['mail', 'today', 'work', 'audit', 'analytics'])).toEqual([
      'mail',
      'today',
      'work',
      '|',
      'audit',
      'analytics',
    ]);
  });

  it('drops the break once the sections are mixed', () => {
    expect(orderSectionedEntries(entries, keyOf, ['audit', 'today', 'work', 'mail', 'analytics'])).toEqual([
      'audit',
      'today',
      'work',
      'mail',
      'analytics',
    ]);
  });

  it('is the default list when nothing is saved', () => {
    expect(orderSectionedEntries(entries, keyOf, null)).toEqual(entries);
  });
});
