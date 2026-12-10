/**
 * The evidence and due-date steps of the onboarding loader (`scripts/onboarding-load.ts`). They call
 * the same repository functions as the onboarding page's Attach evidence step, in the same order:
 * find the folder, crawl it, approve the list, apply it, then mark the rest filed on their due date.
 */
import type { AuthContext } from '@/auth/guards';
import {
  getEvidenceState,
  markRestFiledOnDueDate as markRest,
  resumeEvidenceRun,
  reviewEvidence,
  startEvidenceApply,
  startEvidenceCrawl,
  type EvidenceRunView,
} from '@/db/repositories/compliance-evidence';
import { setEvidenceRoot } from '@/db/repositories/engagement-onboarding';
import { isAdminOrManager } from '@/lib/auth';

type Heading = (text: string) => void;

function counts(run: EvidenceRunView | null | undefined): string {
  const c = run?.counts ?? {};
  return Object.entries(c)
    .filter(([, n]) => n)
    .map(([k, n]) => `${k} ${n}`)
    .join(', ') || 'no files';
}

async function runInline(runId: string): Promise<void> {
  const { runEvidenceInline } = await import('@/jobs/compliance-evidence');
  await runEvidenceInline(runId);
}

/**
 * Step 5. `graphCtx` reads SharePoint and makes the evidence writes: it must be an admin or a
 * manager with a Microsoft 365 connection. Returns the files left in conflict (a proof whose date
 * differs from a filed date the app already holds; nothing is overwritten).
 */
export async function loadEvidence(input: { ctx: AuthContext; graphCtx: AuthContext; engagementId: string; apply: boolean; heading: Heading }): Promise<number> {
  const { graphCtx: actor, engagementId, apply } = input;
  input.heading('5. Evidence');
  if (!isAdminOrManager(actor.role)) {
    console.log(`${actor.email} is not an admin or manager, so the evidence step is left for the page.`);
    return 0;
  }
  let state = await getEvidenceState(actor, engagementId);
  if (!state) {
    console.log('The project is not reachable for this person.');
    return 0;
  }

  if (!state.root) {
    const { findProjectEvidenceRoot } = await import('@/lib/onboarding/evidence/sharepoint');
    let finding;
    try {
      finding = await findProjectEvidenceRoot(actor, engagementId);
    } catch (error) {
      console.log(`SharePoint: ${error instanceof Error ? error.message : String(error)}`);
      console.log(`Connect Microsoft 365 as ${actor.email} (Settings, Connections), or pass --graph-as <admin email>.`);
      return 0;
    }
    if (finding.kind !== 'found') {
      console.log(finding.note);
      return 0;
    }
    console.log(`Evidence folder: ${finding.root.path}`);
    if (!apply) {
      console.log('Would crawl it, approve the list and attach the proofs.');
      return 0;
    }
    await setEvidenceRoot(actor, engagementId, { driveId: finding.root.driveId, itemId: finding.root.itemId, path: finding.root.path });
    state = (await getEvidenceState(actor, engagementId))!;
  } else {
    console.log(`Evidence folder: ${state.root.path ?? state.root.itemId}`);
  }
  if (!apply) {
    console.log(state.run ? `Last run: ${state.run.phase} (${counts(state.run)}).` : 'Would crawl it, approve the list and attach the proofs.');
    return state.run?.counts.conflict ?? 0;
  }

  let run = state.run;
  if (run?.phase === 'applied') {
    console.log(`Already applied on ${run.publishedAt?.slice(0, 10) ?? '—'}: ${counts(run)}. Not crawled again.`);
    return run.counts.conflict ?? 0;
  }
  if (run && run.canResume) {
    console.log(`Resuming the run that stopped in ${run.phase}.`);
    run = await resumeEvidenceRun(actor, engagementId, run.id);
    await runInline(run.id);
  } else if (!run || run.phase !== 'review') {
    run = await startEvidenceCrawl(actor, engagementId);
    console.log('Crawling the folder (metadata, then the text of each proof)…');
    await runInline(run.id);
  }
  run = (await getEvidenceState(actor, engagementId, run.id))?.run ?? null;
  if (!run) return 0;
  if (run.error || run.reconnect) {
    console.log(`The crawl stopped: ${run.error ?? 'reconnect Microsoft 365'}.`);
    return 0;
  }
  console.log(`Crawled ${run.crawl?.files ?? 0} files in ${run.crawl?.folders ?? 0} folders${run.crawl?.truncated ? ' (stopped at the limit)' : ''}: ${counts(run)}.`);

  if (run.phase === 'review') {
    if (!run.approval) run = await reviewEvidence(actor, engagementId, run.id, { approve: true });
    run = await startEvidenceApply(actor, engagementId, run.id);
    console.log('Attaching the proofs (copied to S3, with the SharePoint link)…');
    await runInline(run.id);
    run = (await getEvidenceState(actor, engagementId, run.id))?.run ?? run;
  }
  console.log(`Evidence ${run.phase}${run.error ? `: ${run.error}` : ''}. Files: ${counts(run)}.`);
  return run.counts.conflict ?? 0;
}

/**
 * Step 6 (owner answer 6): open filings of the given months with no filed date and no proof are
 * marked filed on their due date, with a note saying so. With `includeWithProof`, filings whose proof
 * showed no filed date are marked too, with their own note. Runs after the evidence step, so a proof
 * found there wins. A filed row is never changed, and nothing due after today is marked.
 */
export async function markRestFiledOnDueDate(input: {
  ctx: AuthContext;
  engagementId: string;
  apply: boolean;
  range: { from: string; to: string; includeWithProof?: boolean };
  heading: Heading;
}): Promise<void> {
  input.heading(`6. The rest of ${input.range.from} to ${input.range.to} filed on their due date`);
  const { from, to, includeWithProof } = input.range;
  const result = await markRest(input.ctx, input.engagementId, { from, to, includeWithProof: Boolean(includeWithProof), dryRun: !input.apply });
  for (const item of result.items) {
    const proof = item.withProof ? '  [proof attached, no date in it]' : '';
    console.log(`  ${item.dueDate}  ${item.name}${item.periodLabel ? ` (${item.periodLabel})` : ''}${proof}`);
  }
  const later = result.notDueYet ? ` ${result.notDueYet} not due yet stay open.` : '';
  console.log(
    input.apply
      ? `Marked ${result.marked} of ${result.items.length} filed on their due date.${later}`
      : `Would mark ${result.items.length} filed on their due date (after the evidence step, fewer if proofs are found).${later}`,
  );
}
