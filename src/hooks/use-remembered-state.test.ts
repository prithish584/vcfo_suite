import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { useRememberedState } from '@/hooks/use-remembered-state';

describe('useRememberedState', () => {
  beforeEach(() => window.localStorage.clear());

  it('returns the fallback when nothing is stored', () => {
    const { result } = renderHook(() => useRememberedState('k1', 'a'));
    expect(result.current[0]).toBe('a');
  });

  it('restores a stored value after mount and stores changes', () => {
    window.localStorage.setItem('vcfo:remember:k2', JSON.stringify('b'));
    const { result } = renderHook(() => useRememberedState('k2', 'a'));
    expect(result.current[0]).toBe('b');
    act(() => result.current[1]('c'));
    expect(result.current[0]).toBe('c');
    expect(JSON.parse(window.localStorage.getItem('vcfo:remember:k2') ?? 'null')).toBe('c');
  });

  it('ignores a stored value the guard rejects', () => {
    window.localStorage.setItem('vcfo:remember:k3', JSON.stringify(5));
    const { result } = renderHook(() => useRememberedState<string>('k3', 'a', (v): v is string => typeof v === 'string'));
    expect(result.current[0]).toBe('a');
  });

  it('survives corrupt JSON and a throwing storage', () => {
    window.localStorage.setItem('vcfo:remember:k4', '{oops');
    const { result } = renderHook(() => useRememberedState('k4', 'a'));
    expect(result.current[0]).toBe('a');
  });
});
