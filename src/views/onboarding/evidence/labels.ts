import type { ChipTone } from '@/components/ui/spectrum-chip';
import type { EvidenceFileView, EvidenceRunView } from '@/db/repositories/compliance-evidence';
import type { EvidenceOutcome } from '@/lib/onboarding/evidence/types';
import { AppApiError } from '@/lib/toast-errors';

/** What each file outcome is called on the page. */
export const EVIDENCE_OUTCOME_LABEL: Record<EvidenceOutcome, string> = {
  proposed: 'To attach',
  attached: 'Attached',
  filed_date_set: 'Date set',
  conflict: 'Conflict',
  skipped: 'Skipped',
  unmapped: 'Not mapped',
  too_large: 'Too large',
  to_vault: 'In the vault',
  to_registers: 'In labour registers',
  held: 'Held',
  error: 'Error',
};

export const EVIDENCE_OUTCOME_TONE: Record<EvidenceOutcome, ChipTone> = {
  proposed: 'prog',
  attached: 'ok',
  filed_date_set: 'ok',
  conflict: 'bad',
  skipped: 'idle',
  unmapped: 'warn',
  too_large: 'warn',
  to_vault: 'ok',
  to_registers: 'ok',
  held: 'warn',
  error: 'bad',
};

/** The order outcomes are listed in: what needs a person first. */
export const EVIDENCE_OUTCOME_ORDER: EvidenceOutcome[] = [
  'conflict',
  'error',
  'held',
  'unmapped',
  'too_large',
  'proposed',
  'filed_date_set',
  'attached',
  'to_registers',
  'to_vault',
  'skipped',
];

/** A word for where a run stands. */
export function runStatusWord(run: Pick<EvidenceRunView, 'status' | 'phase'>): { word: string; tone: ChipTone } {
  if (run.status === 'failed') return { word: 'Stopped', tone: 'bad' };
  if (run.status === 'published') return { word: 'Applied', tone: 'ok' };
  if (run.status === 'publishing') return { word: 'Applying', tone: 'prog' };
  if (run.phase === 'review') return { word: 'Review', tone: 'warn' };
  return { word: 'Reading SharePoint', tone: 'prog' };
}

/** "1.2 MB" or "84 KB". */
export function fileSize(bytes: number): string {
  if (!bytes) return '';
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** The numbers read from a file, in one short line: reference, amount and date. */
export function factsLine(file: Pick<EvidenceFileView, 'facts'>): string {
  const f = file.facts;
  const reference = f.arn ? `ARN ${f.arn}` : f.tracesToken ? `Token ${f.tracesToken}` : f.trrn ? `TRRN ${f.trrn}` : f.challanCin ? `CIN ${f.challanCin.cin}` : null;
  const amount = f.amount ? `₹${Number(f.amount).toLocaleString('en-IN', { maximumFractionDigits: 2 })}` : null;
  const date = f.filedDate ? `filed ${f.filedDate}` : f.depositDate ? `paid ${f.depositDate}` : null;
  return [reference, amount, date].filter(Boolean).join(' · ');
}

/** The folders above a file, without the file name. */
export function folderOf(path: string): string {
  const parts = path.split('/');
  parts.pop();
  return parts.join(' / ');
}

/** True when a SharePoint read failed because the person's Microsoft 365 token cannot refresh. */
export function isReconnectError(error: unknown): boolean {
  return error instanceof AppApiError && error.code === 'reconnect';
}
