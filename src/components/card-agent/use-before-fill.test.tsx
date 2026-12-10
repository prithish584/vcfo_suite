import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useBeforeFill } from './use-before-fill';

const PROFILE = { company: { name: 'Orbit Labs Private Limited', class: 'Private' } };
const APPROVED = [{ key: 'company.class', valueSha256: 'a'.repeat(64) }];

function wrap() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

function stubFetch() {
  const fn = vi.fn(async (url: string) => {
    const body = url.startsWith('/api/live-browser/approval')
      ? { ok: true, approved: APPROVED, schemaVersion: 1, companyName: 'Orbit Labs', profile: PROFILE, missing: [], notes: [] }
      : { ok: true, schemaVersion: 1, companyName: 'Orbit Labs', profile: PROFILE, missing: [], notes: [] };
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}

afterEach(() => vi.unstubAllGlobals());

describe('useBeforeFill and the G13 approval table (LB-05 follow-up)', () => {
  it('reads the values on screen and their hashes from one answer for a browser task', async () => {
    const fetch = stubFetch();
    const { result } = renderHook(() => useBeforeFill('eng-1', 'spice-a', 'mca-profile', true, null, true), { wrapper: wrap() });
    await waitFor(() => expect(result.current.items).not.toBeNull());
    expect(result.current.approved).toEqual(APPROVED);
    expect(result.current.items?.some((i) => i.key === 'company.class' && i.value === 'Private')).toBe(true);
    const urls = fetch.mock.calls.map((c) => String(c[0]));
    expect(urls.every((u) => u.startsWith('/api/live-browser/approval?engagementId=eng-1&taskId=spice-a'))).toBe(true);
  });

  it('reads only the profile, with no approval table, for a task that is not on the browser route', async () => {
    const fetch = stubFetch();
    const { result } = renderHook(() => useBeforeFill('eng-1', 'spice-a', 'mca-profile', true, null, false), { wrapper: wrap() });
    await waitFor(() => expect(result.current.items).not.toBeNull());
    expect(result.current.approved).toBeNull();
    expect(fetch.mock.calls.every((c) => String(c[0]).includes('/assist-profile'))).toBe(true);
  });
});
