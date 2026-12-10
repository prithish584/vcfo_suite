// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

/**
 * LB-06: the in-page agent runs in the portal page's own JavaScript world. Page scripts must not
 * be able to swap or change `window.__vcfoLive`, which the broker calls for every scan, fill and
 * click, so the guards in it cannot be replaced by the page.
 */
type Api = Record<string, unknown>;
const w = window as unknown as { __vcfoLive?: Api };

describe('in-page agent (LB-06)', () => {
  it('cannot be replaced, deleted or changed by page scripts', async () => {
    await import('../src/inpage/entry');
    const api = w.__vcfoLive!;
    expect(typeof api.handle).toBe('function');

    const fake = { handle: () => 'page' };
    expect(() => {
      'use strict';
      w.__vcfoLive = fake;
    }).toThrow(TypeError);
    expect(w.__vcfoLive).toBe(api);

    expect(Reflect.deleteProperty(window, '__vcfoLive')).toBe(false);
    expect(w.__vcfoLive).toBe(api);

    expect(Object.isFrozen(api)).toBe(true);
    expect(Reflect.set(api, 'handle', () => 'page')).toBe(false);
    expect(Reflect.defineProperty(window, '__vcfoLive', { value: fake })).toBe(false);
    expect(w.__vcfoLive).toBe(api);
  });

  it('keeps the first copy when the script is injected a second time', async () => {
    const api = w.__vcfoLive;
    // A second evaluation of the same bundle must not throw or replace the frozen copy.
    const { vi } = await import('vitest');
    vi.resetModules();
    await import('../src/inpage/entry');
    expect(w.__vcfoLive).toBe(api);
  });
});
