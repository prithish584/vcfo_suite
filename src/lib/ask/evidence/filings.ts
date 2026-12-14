import type { BlockOf, BlockTone } from '@/data/ask/blocks';
import type { EvidenceFileView, EvidencePhase } from '@/db/repositories/compliance-evidence';
import { maskIdentityNumbers } from '@/lib/ask/mask';
import { parsePeriodKey } from '@/lib/compliance/period-key';
import { referenceOf, showIsoDay } from '@/lib/onboarding/evidence/apply';
import type { EvidenceFacts } from '@/lib/onboarding/evidence/types';
import { rangeLabel, type EvidenceRange } from './intent';

/**
 * The filings an evidence run found for a range of months, one row per filing (a filing is one
 * period key, so the challan and the acknowledgement of the same GSTR-3B are one row). Pure: the
 * run view comes from `getEvidenceState`, the existing onboarding crawl's own read, and this file
 * only groups and words it for the chat. It never reads SharePoint and never writes.
 */

export interface EvidenceFilingRow {
  /** The period key, "gst-gstr3b|m|2026-06". */
  key: string;
  /** The form or payment, "GSTR-3B". */
  form: string;
  /** "Jun 2026", "period to 30 Jun 2026" or "FY 2026-27". */
  period: string;
  /** "2026-06": the month the range filter reads. */
  month: string;
  /** "20 Jul 2026", or null when no file gives a date. */
  filedOn: string | null;
  /** ARN, TRACES token, TRRN or challan CIN, masked; null when no file gives one. */
  reference: string | null;
  /** The files that prove it. */
  proofs: number;
  /** What the apply will do, or did. */
  status: string;
  tone: BlockTone;
  /** The file ids, for the card that approves only these. */
  fileIds: string[];
}

/** The month a period key stands for: its month, its period end, or March of its financial year. */
export function periodMonth(periodKey: string | null): string | null {
  const parsed = periodKey ? parsePeriodKey(periodKey) : null;
  if (!parsed) return null;
  if (parsed.kind === 'm') return parsed.value;
  if (parsed.kind === 'p') return parsed.value.slice(0, 7);
  return `${Number(parsed.value.slice(0, 4)) + 1}-03`;
}

export function inRange(month: string | null, range: EvidenceRange): boolean {
  if (!month) return false;
  if (range.from && month < range.from) return false;
  if (range.to && month > range.to) return false;
  return true;
}

/** The outcomes a person reviews before the apply, and the ones an apply leaves. */
const REVIEW_OUTCOMES = new Set(['proposed', 'conflict', 'error']);
const APPLIED_OUTCOMES = new Set(['attached', 'filed_date_set', 'conflict', 'error']);

/** A file of the run that a filing row may show. */
export function countsForFiling(file: EvidenceFileView, phase: EvidencePhase): boolean {
  if (!file.periodKey || file.excluded) return false;
  return (phase === 'applied' || phase === 'applying' ? APPLIED_OUTCOMES : REVIEW_OUTCOMES).has(file.outcome);
}

const REFERENCE_ORDER: ReadonlyArray<keyof EvidenceFacts> = ['arn', 'tracesToken', 'trrn', 'challanCin'];

function bestReference(files: readonly EvidenceFileView[]): string | null {
  for (const key of REFERENCE_ORDER) {
    const file = files.find((f) => f.facts[key]);
    if (file) return referenceOf(file.facts);
  }
  return null;
}

const day = (iso: string | null | undefined) => (iso ? showIsoDay(iso.slice(0, 10)) : null);

function statusOf(files: readonly EvidenceFileView[], phase: EvidencePhase, filedOn: string | null): { status: string; tone: BlockTone } {
  const first = files[0]!;
  const conflict = files.find((f) => f.outcome === 'conflict');
  if (conflict) return { status: `Conflict: already filed on ${day(conflict.instanceFiledOn) ?? 'another date'}`, tone: 'bad' };
  const error = files.find((f) => f.outcome === 'error');
  if (error) return { status: 'Could not attach (see the onboarding page)', tone: 'bad' };
  if (phase === 'applied' || phase === 'applying') {
    if (files.some((f) => f.outcome === 'filed_date_set')) return { status: 'Proof attached, marked filed', tone: 'ok' };
    return { status: 'Proof attached', tone: 'ok' };
  }
  if (!first.instanceId) return { status: 'Not on the calendar yet (the apply builds it first)', tone: 'warn' };
  if (first.instanceStatus === 'filed') return { status: `Attach proof (filed on ${day(first.instanceFiledOn) ?? 'record'})`, tone: 'ok' };
  if (filedOn) return { status: `Attach proof and mark filed on ${filedOn}`, tone: 'prog' };
  return { status: 'Attach proof (no filed date in the file)', tone: 'warn' };
}

/**
 * The filings in the range, in month order and then by form. A file left out at the review, a
 * working, an unmapped file and a file outside the range are not filings here.
 */
export function filingsInRange(files: readonly EvidenceFileView[], range: EvidenceRange, phase: EvidencePhase): EvidenceFilingRow[] {
  const groups = new Map<string, EvidenceFileView[]>();
  for (const file of files) {
    if (!countsForFiling(file, phase) || !inRange(periodMonth(file.periodKey), range)) continue;
    const list = groups.get(file.periodKey!) ?? [];
    list.push(file);
    groups.set(file.periodKey!, list);
  }
  const rows: EvidenceFilingRow[] = [];
  for (const [key, list] of groups) {
    const first = list[0]!;
    const proposed = list.map((f) => f.proposedFiledOn).find(Boolean) ?? null;
    const factDate = list.map((f) => f.facts.filedDate ?? f.facts.depositDate).find(Boolean) ?? null;
    const filedOn = day(proposed ?? (first.instanceStatus === 'filed' ? first.instanceFiledOn : null) ?? factDate);
    const reference = bestReference(list);
    rows.push({
      key,
      form: first.obligationName ?? first.obligationId ?? 'Filing',
      period: first.periodLabel ?? key,
      month: periodMonth(key)!,
      filedOn,
      reference: reference ? maskIdentityNumbers(reference) : null,
      proofs: list.length,
      ...statusOf(list, phase, filedOn),
      fileIds: list.map((f) => f.id),
    });
  }
  return rows.sort((a, b) => a.month.localeCompare(b.month) || a.form.localeCompare(b.form));
}

/** The table a person reviews: at most 20 rows, the title says how many there are in all. */
export const TABLE_ROWS = 20;

const cell = (value: string | number | null, max = 120) => (value === null || value === '' ? '—' : String(value).replace(/\s+/g, ' ').trim().slice(0, max));

export function filingsTable(rows: readonly EvidenceFilingRow[], range: EvidenceRange): BlockOf<'table'> | null {
  if (rows.length === 0) return null;
  const shown = rows.slice(0, TABLE_ROWS);
  const head = `Filings, ${rangeLabel(range)}`;
  const title = rows.length > shown.length ? `${head} (${shown.length} of ${rows.length})` : `${head} (${rows.length})`;
  return {
    type: 'table',
    title: title.slice(0, 80),
    columns: ['Filing', 'Period', 'Filed on', 'Reference', 'Proofs', 'What happens'],
    rows: shown.map((r) => [cell(r.form), cell(r.period), cell(r.filedOn), cell(r.reference), cell(r.proofs), cell(r.status)]),
    numeric: [4],
  };
}

/** "GSTR-3B, Jun 2026, filed 20 Jul 2026, ARN AA06…": one filing in a sentence, for the agent. */
export function filingLine(row: EvidenceFilingRow): string {
  return [row.form, row.period, row.filedOn ? `filed ${row.filedOn}` : null, row.reference ? `ref ${row.reference}` : null, row.status.toLowerCase()].filter(Boolean).join(', ');
}

/** The first `max` filings as lines, then "and N more". */
export function filingsList(rows: readonly EvidenceFilingRow[], max = 10): string {
  const shown = rows.slice(0, max).map(filingLine);
  const more = rows.length - shown.length;
  return `${shown.join('; ')}${more > 0 ? `; and ${more} more` : ''}`;
}
