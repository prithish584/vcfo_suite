'use client';

/**
 * Shared parts of the Registrations list and record: the credentials query (the same cache
 * key as the Credentials page), the status chip, the owner chip and the date tile.
 */
import { useQuery } from '@tanstack/react-query';
import { cn } from '@/lib/utils';
import { StatusBox, type StatusBoxState } from '@/components/ui/status-box';
import type { CredentialsPayload } from '@/lib/client-portal/credentials';
import { useRegistrationFacts } from '@/hooks/use-registration-facts';
import type { RegistrationFactsMap } from '@/lib/registrations/registration-facts';
import { portalHref } from '../../routes';
import type { RegItem, RegStatus } from './model';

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

/** Solid fills for the progress flow bar (R-25). */
export const REG_FILL: Record<RegStatus, string> = {
  Done: 'bg-positive-mid',
  'In progress': 'bg-brand',
  Waiting: 'bg-waiting-mid',
  'Due soon': 'bg-warning-mid',
  Overdue: 'bg-danger-mid',
  'Not started': 'bg-upcoming-mid',
};
const REG_BOX: Record<RegStatus, StatusBoxState> = {
  Done: 'done',
  'In progress': 'todo',
  Waiting: 'todo',
  'Due soon': 'soon',
  Overdue: 'overdue',
  'Not started': 'todo',
};
export const REG_ORDER: RegStatus[] = ['Overdue', 'Waiting', 'In progress', 'Not started', 'Done'];

/** The word a registration shows: a finished one is Granted, as in the prototype. */
export function regWord(s: RegStatus): string {
  return s === 'Done' ? 'Granted' : s;
}

export function RegChip({ r, className }: { r: Pick<RegItem, 'status' | 'notNeeded'>; className?: string }) {
  if (r.notNeeded) return <span className={cn('text-[12.5px] text-ink-muted', className)}>Not needed</span>;
  // Who holds the work stays a plain word; the due state is the one status sign (P26).
  if (r.status === 'Waiting' || r.status === 'In progress')
    return <span className={cn('text-[12.5px] text-ink-muted', className)}>{r.status}</span>;
  return <StatusBox state={REG_BOX[r.status]} label={regWord(r.status)} className={className} />;
}

/** The date a row shows: the done date, else the due date. */
export function regDate(r: RegItem): string | undefined {
  return r.status === 'Done' ? r.doneOn : r.due;
}

