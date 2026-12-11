import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const replace = vi.fn();
let search = new URLSearchParams('');
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace }),
  useSearchParams: () => search,
}));

const { useViewParams } = await import('@/views/compliances/view-params');
const MEMORY = { key: 'test:params', params: ['state', 'by'] } as const;

describe('useViewParams memory', () => {
  beforeEach(() => {
    window.localStorage.clear();
    replace.mockClear();
  });

  it('restores the saved params when the URL has none', () => {
    window.localStorage.setItem('vcfo:remember:test:params', JSON.stringify({ state: 'late', by: '' }));
    search = new URLSearchParams('');
    renderHook(() => useViewParams('/x/obligations', false, MEMORY));
    expect(replace).toHaveBeenCalledWith('/x/obligations?state=late', { scroll: false });
  });

  it('keeps the URL when it has params, and stores them', () => {
    window.localStorage.setItem('vcfo:remember:test:params', JSON.stringify({ state: 'late', by: '' }));
    search = new URLSearchParams('by=area');
    renderHook(() => useViewParams('/x/obligations', false, MEMORY));
    expect(replace).not.toHaveBeenCalled();
    expect(JSON.parse(window.localStorage.getItem('vcfo:remember:test:params') ?? '{}')).toEqual({ state: '', by: 'area' });
  });

  it('does nothing when embedded', () => {
    window.localStorage.setItem('vcfo:remember:test:params', JSON.stringify({ state: 'late' }));
    search = new URLSearchParams('');
    renderHook(() => useViewParams('/x/obligations', true, MEMORY));
    expect(replace).not.toHaveBeenCalled();
  });
});
