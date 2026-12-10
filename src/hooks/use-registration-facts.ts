'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { RegistrationFacts, RegistrationFactsMap } from '@/lib/registrations/registration-facts';
import { openFile } from '@/lib/open-file';

export type { RegistrationFacts, RegistrationFactsMap };

const KEY = 'registration-facts';
/** The query key prefix, for callers that change a registration and refresh its facts. */
export const REGISTRATION_FACTS_KEY = KEY;

/**
 * Registration numbers, dates, certificates and renewal dates (G-05, G-06) from
 * `GET /api/registrations`, by app engagement id, then by step id. Without an
 * `engagementId` a staff member gets every engagement in scope (the Registrations list);
 * a client always gets its own engagement.
 */
export function useRegistrationFacts(opts: { engagementId?: string | null; enabled?: boolean } = {}) {
  const engagementId = opts.engagementId?.trim() || null;
  return useQuery({
    queryKey: [KEY, engagementId ?? 'scope'],
    enabled: opts.enabled ?? true,
    staleTime: 30_000,
    retry: false,
    queryFn: async (): Promise<Record<string, RegistrationFactsMap>> => {
      const q = engagementId ? `?engagementId=${encodeURIComponent(engagementId)}` : '';
      const res = await fetch(`/api/registrations${q}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(String(res.status));
      return ((await res.json()) as { byEngagement: Record<string, RegistrationFactsMap> }).byEngagement ?? {};
    },
  });
}

export interface RegistrationDatesPatch {
  engagementId: string;
  stepId: string;
  issuedOn: string | null;
  expiresOn: string | null;
  renewEveryMonths: number | null;
}

/** Staff save one registration's issue date, expiry and renewal period. */
export function useSetRegistrationDates() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (patch: RegistrationDatesPatch): Promise<RegistrationFactsMap> => {
      const res = await fetch('/api/registrations/dates', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(patch),
      });
      const out = (await res.json().catch(() => ({}))) as { facts?: RegistrationFactsMap; error?: string };
      if (!res.ok || !out.facts) throw new Error(out.error ?? String(res.status));
      return out.facts;
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: [KEY] }),
  });
}

/** The signed link of one registration's certificate: inline for a new tab, or as a download. */
async function certificateUrl(stepId: string, engagementId?: string | null, download = false): Promise<string> {
  const q = new URLSearchParams({ stepId });
  if (engagementId) q.set('engagementId', engagementId);
  if (download) q.set('download', '1');
  const res = await fetch(`/api/registrations/certificate?${q.toString()}`, { cache: 'no-store' });
  const out = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
  if (!res.ok || !out.url) throw new Error(out.error === 'not_found' ? 'The certificate is not uploaded yet.' : 'The certificate could not be opened.');
  return out.url;
}

/** Open one registration's certificate in a new tab (the app tab stays). A failure is a toast. */
export async function openRegistrationCertificate(stepId: string, engagementId?: string | null): Promise<void> {
  await openFile(() => certificateUrl(stepId, engagementId));
}
