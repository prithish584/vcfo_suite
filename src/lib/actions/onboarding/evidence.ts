import 'server-only';

import { z } from 'zod';
import { EvidenceError, getEvidenceState, reviewEvidence, startEvidenceApply } from '@/db/repositories/compliance-evidence';
import type { RowCheck } from '@/lib/ask/changeset/types';
import { filingsInRange, filingsList, type EvidenceFilingRow } from '@/lib/ask/evidence/filings';
import { rangeLabel, type EvidenceRange } from '@/lib/ask/evidence/intent';
import { evidenceForPeriod, queueEvidence } from '@/lib/ask/evidence/read';
import { jsonTarget, loadEngagement, oneRow, recheckOf, STAFF_ROLES, unavailable } from '../shared';
import { defineAction, type ActionContext, type ActionRecheck, type ActionResult } from '../types';
import { projectOnboardingHref } from './status';

/**
 * Compliance filings from the client's SharePoint evidence folder, through the onboarding evidence
 * crawl (`src/db/repositories/compliance-evidence.ts`, `src/lib/ask/evidence/read.ts`). Two thin
 * actions over the crawl's own repository functions:
 *
 *   `onboarding.readEvidence` (T1, staff who reach the project): starts, resumes or reports the
 *     crawl of `<client>/*- VCFO/Statutory Payments & Filings`, and once it is read, lists the
 *     filings it matched for a range of months. It reads SharePoint and stores a preview list only;
 *     no filing changes. The page's "Read the folder" is the same step.
 *   `onboarding.applyEvidence` (T2, admins and managers): the review card. Accepting it approves the
 *     crawled list for that range (files outside the range are left out, with the reviewer's name)
 *     and starts the apply, which copies each proof into the app, fills empty ARNs and amounts, and
 *     sets a filed date only where the filing has none. A different date is a conflict and is never
 *     overwritten. The page's Approve and Apply are the same two steps.
 */

const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use a month like 2026-06');

const readInput = z.object({
  engagementId: z.string().min(1),
  /** The first month, "2026-06". Leave out for every month the folder holds. */
  from: month.optional(),
  /** The last month, "2026-11". */
  to: month.optional(),
});

const rangeOf = (i: { from?: string; to?: string }): EvidenceRange => {
  const from = i.from ?? i.to ?? null;
  const to = i.to ?? i.from ?? null;
  return from && to && from > to ? { from: to, to: from } : { from, to };
};

function onboardingHref(actx: ActionContext, loaded: NonNullable<Awaited<ReturnType<typeof loadEngagement>>>): string {
  return projectOnboardingHref(actx.auth.role, { engagementId: loaded.row.id, slug: loaded.row.slug ?? null });
}

/** The words the agent gets for a crawled list: every filing by name, then how it is approved. */
export function reviewSummary(input: { companyName: string; range: EvidenceRange; rows: readonly EvidenceFilingRow[]; runId: string; canPublish: boolean }): string {
  const { companyName, range, rows } = input;
  const label = rangeLabel(range);
  if (rows.length === 0) return `The folder read for ${companyName} found no filings for ${label}. The onboarding page lists every file it saw.`;
  const head = `${rows.length} filing${rows.length === 1 ? '' : 's'} for ${companyName}, ${label}, from the Statutory Payments & Filings folder: ${filingsList(rows)}.`;
  return input.canPublish
    ? `${head} To put them on a review card, call do_onboarding_applyEvidence with runId ${input.runId}.`
    : `${head} A manager or admin approves the list on the onboarding page; nothing is filed until then.`;
}

export const readEvidence = defineAction({
  name: 'onboarding.readEvidence',
  description:
    "Fill a client's compliance filings (filed dates, ARN, SRN, TRRN, challans and proof files) from their SharePoint folder '<client> - VCFO/Statutory Payments & Filings', for a range of months (from and to as YYYY-MM). It runs the onboarding evidence crawl as the person: it starts or resumes reading the folder, or, once the read is done, lists the filings it matched to the calendar. Nothing is written to a filing until a manager or admin accepts the review card. Use this, not sharepoint.fetch, when the user asks to fill, update or attach compliance filings, filed dates, ARNs, challans or proofs from SharePoint or the Statutory Payments & Filings folder.",
  capability: "Fill a client's compliance filings (filed dates, ARNs, proofs) from its Statutory Payments & Filings folder, after you review them",
  input: readInput,
  tier: 'T1',
  roles: STAFF_ROLES,
  preview: async () => null,
  async execute(actx, i): Promise<ActionResult> {
    const loaded = await loadEngagement(actx.auth, i.engagementId);
    if (!loaded) return { ok: false, error: 'This project is not available.' };
    const range = rangeOf(i);
    const href = onboardingHref(actx, loaded);
    const read = await evidenceForPeriod(actx.auth, loaded.row.id, range, { now: actx.now });
    if (read.kind === 'refused') return { ok: false, error: read.message };
    if (read.kind === 'running' || read.kind === 'started') return { ok: true, summary: read.message, href };
    if (read.kind === 'applied') {
      return {
        ok: true,
        summary: read.rows.length
          ? `The proofs for ${loaded.companyName} were attached in the last hour. ${rangeLabel(range)}: ${filingsList(read.rows)}.`
          : `The proofs for ${loaded.companyName} were attached in the last hour, with none for ${rangeLabel(range)}.`,
        href,
      };
    }
    return { ok: true, summary: reviewSummary({ companyName: loaded.companyName, range, rows: read.rows, runId: read.run.id, canPublish: read.canPublish }), href };
  },
});

const applyInput = z.object({
  engagementId: z.string().min(1),
  /** The crawled list, as onboarding.readEvidence named it. */
  runId: z.string().uuid(),
  from: month.optional(),
  to: month.optional(),
});
type ApplyInput = z.infer<typeof applyInput>;

/** The crawled list as it stands now, and the proposed files in and out of the range. */
async function listFor(actx: ActionContext, i: ApplyInput) {
  const state = await getEvidenceState(actx.auth, i.engagementId, i.runId);
  const run = state?.run && state.run.id === i.runId ? state.run : null;
  if (!state || !run) return null;
  const range = rangeOf(i);
  const rows = filingsInRange(run.files, range, 'review');
  const inRangeIds = new Set(rows.flatMap((r) => r.fileIds));
  const proposed = run.files.filter((f) => f.outcome === 'proposed' && !f.excluded);
  return {
    state,
    run,
    range,
    rows,
    attach: proposed.filter((f) => inRangeIds.has(f.id)),
    outside: proposed.filter((f) => !inRangeIds.has(f.id)).map((f) => f.id),
  };
}

async function check(actx: ActionContext, i: ApplyInput): Promise<ActionRecheck> {
  const loaded = await loadEngagement(actx.auth, i.engagementId);
  if (!loaded) return unavailable();
  const list = await listFor(actx, i);
  if (!list) return unavailable('This evidence list is not available.');
  const { state, run, range, rows, attach } = list;
  const checks: RowCheck[] = [{ rule: 'scope', ok: true }];
  if (!state.canPublish) checks.push({ rule: 'owner', ok: false, message: 'Held: a manager or admin approves the evidence list.' });
  else checks.push({ rule: 'owner', ok: true });
  if (state.runs[0]?.id !== run.id) checks.push({ rule: 'current', ok: false, message: 'Held: a newer read of the folder replaced this list. Ask again for the newest one.' });
  else if (!(run.status === 'preview' && run.phase === 'review')) checks.push({ rule: 'current', ok: false, message: 'Held: this list is no longer waiting for review.' });
  else checks.push({ rule: 'current', ok: true });
  if (attach.length === 0) checks.push({ rule: 'file', ok: false, message: `Held: no proofs to attach for ${rangeLabel(range)}.` });
  else checks.push({ rule: 'file', ok: true });
  const marks = rows.filter((r) => r.status.startsWith('Attach proof and mark filed')).length;
  return recheckOf(checks, {
    oldValue: '',
    value: `${rows.length} filings`,
    displayOld: '',
    displayNew: `${attach.length} proof${attach.length === 1 ? '' : 's'} for ${rows.length} filing${rows.length === 1 ? '' : 's'} of ${loaded.companyName}, ${rangeLabel(range)}. ${marks} filed date${marks === 1 ? '' : 's'} to set where none is recorded; a different recorded date stays and shows as a conflict.`,
  });
}

export const applyEvidence = defineAction({
  name: 'onboarding.applyEvidence',
  description:
    "Put the filings onboarding.readEvidence listed on a review card. Accepting it approves the crawled list for those months and attaches the proofs: each file is copied into the app with its SharePoint link, empty ARNs and amounts are filled, and a filed date is set only where the filing has none. Needs the runId onboarding.readEvidence returned. Admins and managers only.",
  input: applyInput,
  tier: 'T2',
  roles: ['super_admin', 'admin', 'manager'],
  async preview(actx, i) {
    const checked = await check(actx, i);
    return oneRow({
      title: 'Attach SharePoint proofs to filings',
      tier: 'T2',
      engagementId: i.engagementId,
      action: 'onboarding.applyEvidence',
      target: jsonTarget({ ...i }),
      label: `Filings · ${rangeLabel(rangeOf(i))}`,
      checked,
      source: { kind: 'record', fileName: 'Statutory Payments & Filings' },
    });
  },
  recheck: (actx, i) => check(actx, i),
  async execute(actx, i): Promise<ActionResult> {
    const loaded = await loadEngagement(actx.auth, i.engagementId);
    if (!loaded) return { ok: false, error: 'This project is not available.' };
    if (actx.auth.demo) return { ok: false, error: 'A demo login cannot attach proofs.' };
    const list = await listFor(actx, i);
    if (!list) return { ok: false, error: 'This evidence list is not available.' };
    try {
      // The page's review and Apply, in order: leave out the files outside the months asked for, approve, apply.
      await reviewEvidence(actx.auth, loaded.row.id, i.runId, { exclude: list.outside, approve: true });
      const run = await startEvidenceApply(actx.auth, loaded.row.id, i.runId);
      await queueEvidence(run.id);
    } catch (error) {
      if (error instanceof EvidenceError) return { ok: false, error: error.message };
      throw error;
    }
    return {
      ok: true,
      summary: `Started attaching ${list.attach.length} proofs to ${list.rows.length} filings of ${loaded.companyName}, ${rangeLabel(list.range)}. The onboarding page shows the progress and any conflict.`,
      href: onboardingHref(actx, loaded),
    };
  },
});
