'use client';

/**
 * Shared parts of the Registrations list and record: the credentials query (the same cache
 * key as the Credentials page) and the client status sign (`client-status.ts`).
 */
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSubjectInputs } from '@/components/compliances/use-compliance-records';
import { GST_STEP_ID } from '@/lib/registrations/gst-tracker';
import { LUT_STEP_ID } from '@/lib/registrations/lut-tracker';
import { cn } from '@/lib/utils';
import { Circle, CircleAlert, CircleCheck, CircleDashed, CircleX, Hourglass, MessageCircleQuestion, type LucideIcon } from 'lucide-react';
import { CLIENT_REG_SHORT, type ClientRegStatus, type ClientRegistration } from '@/lib/registrations/client-status';
import type { CredentialsPayload } from '@/lib/client-portal/credentials';
import { useRegistrationFacts } from '@/hooks/use-registration-facts';
import type { RegistrationFactsMap } from '@/lib/registrations/registration-facts';
import { portalHref } from '../../routes';

export const REGISTRATIONS_BASE = portalHref('registrations');

export function registrationHref(id: string): string {
  return `${REGISTRATIONS_BASE}/${encodeURIComponent(id)}`;
}

/** The credentials workbook (GET /api/client/credentials). Numbers are not secret cells. */
export function useRegCredentials(enabled = true) {
  return useQuery({
    queryKey: ['client-portal', 'credentials'],
    enabled,
    queryFn: async (): Promise<CredentialsPayload> => {
      const res = await fetch('/api/client/credentials', { cache: 'no-store' });
      if (!res.ok) throw new Error(String(res.status));
      return ((await res.json()) as { credentials: CredentialsPayload }).credentials;
    },
    staleTime: 15_000,
    retry: false,
  });
}

/** The client's own registration facts (GET /api/registrations), by step id. */
export function useClientRegistrationFacts(enabled = true): { facts: RegistrationFactsMap | null; isError: boolean } {
  const q = useRegistrationFacts({ enabled });
  const facts = q.data ? (Object.values(q.data)[0] ?? null) : null;
  return { facts, isError: q.isError };
}

type TrackerValues = Record<string, string | null>;

/**
 * The GST and LUT tracker values (their SBC fields), by step id: where the ARN, the department
 * query and the outcome live. The same cache as the trackers on the record page.
 */
export function useRegTrackers(enabled = true): Record<string, TrackerValues> {
  const gst = useSubjectInputs({ kind: 'registration', key: GST_STEP_ID, enabled });
  const lut = useSubjectInputs({ kind: 'registration', key: LUT_STEP_ID, enabled });
  return useMemo(() => {
    const out: Record<string, TrackerValues> = {};
    if (gst.data) out[GST_STEP_ID] = Object.fromEntries(gst.data.sbc.map((f) => [f.key, f.value]));
    if (lut.data) out[LUT_STEP_ID] = Object.fromEntries(lut.data.sbc.map((f) => [f.key, f.value]));
    return out;
  }, [gst.data, lut.data]);
}

/** One sign per client status (P26: signs over words); the colour is the information. */
const SIGN: Record<ClientRegStatus, { Icon: LucideIcon; tone: string }> = {
  'not-started': { Icon: Circle, tone: 'text-ink-faint' },
  'needs-you': { Icon: CircleAlert, tone: 'text-highlight' },
  'in-progress': { Icon: CircleDashed, tone: 'text-brand-text' },
  filed: { Icon: Hourglass, tone: 'text-info' },
  query: { Icon: MessageCircleQuestion, tone: 'text-warning' },
  approved: { Icon: CircleCheck, tone: 'text-positive' },
  rejected: { Icon: CircleX, tone: 'text-danger' },
};

/**
 * The client status of a registration (`client-status.ts`): its sign, and the word beside it
 * unless `signOnly` (the word is then the sign's name). "Not needed" stays a muted word.
 */
export function RegChip({
  r,
  signOnly,
  short,
  className,
}: {
  r: { client: Pick<ClientRegistration, 'status' | 'word'>; notNeeded: boolean };
  signOnly?: boolean;
  short?: boolean;
  className?: string;
}) {
  if (r.notNeeded) return <span className={cn('text-[12.5px] text-ink-muted', className)}>Not needed</span>;
  const { Icon, tone } = SIGN[r.client.status];
  const word = short ? CLIENT_REG_SHORT[r.client.status] : r.client.word;
  return (
    <span className={cn('inline-flex min-w-0 items-center gap-1.5 text-[12.5px] font-medium', tone, className)} title={signOnly ? r.client.word : undefined}>
      <Icon size={15} strokeWidth={1.9} className="flex-none" {...(signOnly ? { role: 'img', 'aria-label': r.client.word } : { 'aria-hidden': true })} />
      {signOnly ? null : <span className="truncate">{word}</span>}
    </span>
  );
}
