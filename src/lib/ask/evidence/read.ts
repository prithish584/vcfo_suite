import 'server-only';

import type { AuthContext } from '@/auth/guards';
import { recordAuditEvent } from '@/db/repositories/audit-events';
import {
  EvidenceError,
  getEvidenceState,
  resumeEvidenceRun,
  startEvidenceCrawl,
  type EvidenceRunView,
} from '@/db/repositories/compliance-evidence';
import { setEvidenceRoot } from '@/db/repositories/engagement-onboarding';
import { EvidenceSourceError, findProjectEvidenceRoot, reconnectHref } from '@/lib/onboarding/evidence/sharepoint';
import { filingsInRange, type EvidenceFilingRow } from './filings';
import { rangeLabel, type EvidenceRange } from './intent';

/**
 * Ask VCFO's way into the onboarding evidence crawl (`src/db/repositories/compliance-evidence.ts`):
 * the crawl that reads `<client>/*- VCFO/Statutory Payments & Filings`, reads each proof's ARN,
 * challan and filed date, and matches it to the calendar. There is no second crawl here. This file
 * only decides which of the crawl's own steps the request needs, as the person who asked:
 *
 *   - no evidence folder yet: find it under the linked client folder and keep it, as the
 *     onboarding page's "Find" does (`POST /api/engagements/:id/evidence/root`, `auto`);
 *   - a crawl running: say how far it is;
 *   - a crawl that stopped: resume it, as the page's Resume does (a stopped apply is left to the
 *     page, where a manager or admin sees what it already wrote);
 *   - a list waiting for review (crawled in the last six hours): the filings in the range;
 *   - an apply finished in the last hour: what it did for the range;
 *   - anything else: start a new crawl, as the page's "Read the folder" does.
 *
 * The repository keeps every rule: staff who reach the project crawl, admins and managers approve
 * and apply, and nothing is written to a filing before a person approves the list.
 */

/** A crawled list this recent is reviewed as it stands; an older one is read again. */
export const REVIEW_FRESH_MS = 6 * 60 * 60_000;
/** An apply this recent is reported; an older one starts a new crawl. */
export const APPLIED_FRESH_MS = 60 * 60_000;

export type EvidenceRead =
  | { kind: 'refused'; message: string; reconnectHref?: string }
  | { kind: 'running'; runId: string; message: string }
  | { kind: 'started'; runId: string; message: string }
  | { kind: 'review'; run: EvidenceRunView; rows: EvidenceFilingRow[]; canPublish: boolean }
  | { kind: 'applied'; run: EvidenceRunView; rows: EvidenceFilingRow[] };

export interface EvidenceReadDeps {
  now?: Date;
  /** How a queued run continues when Inngest is missing; a route passes Next's `after`. */
  schedule?: (task: () => Promise<void>) => void;
}

/**
 * Hands a started or resumed run to its job (`src/jobs/compliance-evidence.ts`). The job module is
 * loaded on first use, because it registers an Inngest function when it loads, and the chat and the
 * action registry must load without Inngest (tests mock `@/jobs/client` with `send` only).
 */
export async function queueEvidence(runId: string, schedule?: (task: () => Promise<void>) => void): Promise<'queued' | 'inline'> {
  const { queueEvidenceRun } = await import('@/jobs/compliance-evidence');
  return queueEvidenceRun(runId, schedule);
}

const busy = (run: EvidenceRunView) =>
  run.status === 'publishing' || (run.status === 'preview' && (run.phase === 'listing' || run.phase === 'reading'));

function progressLine(run: EvidenceRunView): string {
  if (run.status === 'publishing') {
    const a = run.apply;
    return a ? `Attaching the proofs: ${a.processed} of ${a.total} filings done.` : 'Attaching the proofs now.';
  }
  const r = run.reading;
  if (run.phase === 'reading' && r) return `Reading the proofs: ${r.done} of ${r.total} files read.`;
  return 'Listing the files in the folder now.';
}

function refusedFrom(error: unknown, ctx: AuthContext): EvidenceRead {
  if (error instanceof EvidenceSourceError) {
    return { kind: 'refused', message: error.message, ...(error.reconnect ? { reconnectHref: reconnectHref(ctx) } : {}) };
  }
  if (error instanceof EvidenceError) return { kind: 'refused', message: error.message };
  if (error instanceof Error && error.message === 'onboarding_not_started') {
    return { kind: 'refused', message: 'Onboarding has not started for this project. Apply its start point on the onboarding page first.' };
  }
  throw error;
}

/** Finds and keeps the evidence folder when the project has none, as the page's "Find" does. */
async function ensureRoot(ctx: AuthContext, engagementId: string): Promise<EvidenceRead | null> {
  const finding = await findProjectEvidenceRoot(ctx, engagementId);
  if (finding.kind !== 'found') return { kind: 'refused', message: finding.note };
  const onboarding = await setEvidenceRoot(ctx, engagementId, { driveId: finding.root.driveId, itemId: finding.root.itemId, path: finding.root.path });
  await recordAuditEvent(ctx, {
    engagementId: onboarding.engagementId,
    action: 'onboarding.evidence.root',
    summary: `Onboarding evidence folder set to ${finding.root.path}`,
    metadata: { auto: true, via: 'ask' },
  });
  return null;
}

async function start(ctx: AuthContext, engagementId: string, deps: EvidenceReadDeps, range: EvidenceRange): Promise<EvidenceRead> {
  const run = await startEvidenceCrawl(ctx, engagementId);
  await queueEvidence(run.id, deps.schedule);
  return {
    kind: 'started',
    runId: run.id,
    message: `I started reading the Statutory Payments & Filings folder (${run.rootPath ?? 'the evidence folder'}) for ${rangeLabel(range)}. It reads every proof's ARN, challan and filed date and matches it to the calendar, which takes a few minutes. Ask me again then and I will list the filings for review.`,
  };
}

/**
 * The evidence step this request needs, for one project and a range of months. Staff only; the
 * repository refuses anyone else and any project out of the person's reach.
 */
export async function evidenceForPeriod(ctx: AuthContext, engagementId: string, range: EvidenceRange, deps: EvidenceReadDeps = {}): Promise<EvidenceRead> {
  const now = deps.now ?? new Date();
  if (ctx.demo) return { kind: 'refused', message: 'A demo login cannot read SharePoint.' };
  try {
    let state = await getEvidenceState(ctx, engagementId);
    if (!state) return { kind: 'refused', message: 'This project is not available.' };
    if (!state.root) {
      const refused = await ensureRoot(ctx, engagementId);
      if (refused) return refused;
      state = (await getEvidenceState(ctx, engagementId)) ?? state;
    }
    const run = state.run;
    if (run?.reconnect) {
      return { kind: 'refused', message: 'The last read of the folder stopped because Microsoft 365 needs to be reconnected. Reconnect it in Settings > Connections, then ask again.', reconnectHref: reconnectHref(ctx) };
    }
    // A stopped apply writes filings, so it is resumed on the onboarding page, where a manager or
    // admin sees what it already did; a new crawl would replace the list it was applying.
    if (run && run.phase === 'applying' && (run.status === 'failed' || run.canResume)) {
      return { kind: 'refused', message: 'The last apply of the evidence list stopped before it finished. A manager or admin resumes it on the onboarding page.' };
    }
    if (run && run.canResume) {
      const resumed = await resumeEvidenceRun(ctx, engagementId, run.id);
      await queueEvidence(resumed.id, deps.schedule);
      return { kind: 'running', runId: resumed.id, message: `The last read of the folder had stopped, so I resumed it. ${progressLine(resumed)}` };
    }
    if (run && busy(run)) return { kind: 'running', runId: run.id, message: progressLine(run) };
    if (run && run.status === 'preview' && run.phase === 'review' && now.getTime() - Date.parse(run.createdAt) <= REVIEW_FRESH_MS) {
      return { kind: 'review', run, rows: filingsInRange(run.files, range, 'review'), canPublish: state.canPublish };
    }
    if (run && run.status === 'published' && run.publishedAt && now.getTime() - Date.parse(run.publishedAt) <= APPLIED_FRESH_MS) {
      return { kind: 'applied', run, rows: filingsInRange(run.files, range, 'applied') };
    }
    return await start(ctx, engagementId, deps, range);
  } catch (error) {
    return refusedFrom(error, ctx);
  }
}
