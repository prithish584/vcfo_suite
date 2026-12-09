import { inngest } from './client';
import { systemEvidenceStep, systemFailEvidenceRun, type EvidenceStepDeps } from '@/db/repositories/compliance-evidence';
import { openEvidenceSource } from '@/lib/onboarding/evidence/sharepoint';

/**
 * The onboarding evidence run (client onboarding M4). A person starts a crawl of the project's
 * SharePoint evidence folder, or a manager or admin applies an approved list, on the onboarding
 * page. The job then runs the run in steps (`systemEvidenceStep`): the crawl lists the folder,
 * reads a few PDFs per step and stops for review; the apply attaches a few filings per step. Each
 * step acts as the person who started the run and reads SharePoint with their own Microsoft 365
 * token; when that token cannot refresh, the run stops and the step asks them to reconnect. It
 * reads SharePoint only, writes proofs and filing status, and sends no messages.
 *
 * Production has no Inngest keys, so `queueEvidenceRun` runs the same steps in this process when
 * Inngest cannot take the event. Every step writes its progress, so a stopped run resumes where it
 * was. The page polls the run while it moves.
 */

export const EVIDENCE_RUN_EVENT = 'onboarding/evidence.run';

/** One run takes at most this many steps; 2,000 PDFs read eight at a time need 250. */
export const EVIDENCE_RUN_MAX_STEPS = 400;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The real SharePoint reader; tests pass their own. */
export const evidenceStepDeps: EvidenceStepDeps = { openSource: openEvidenceSource };

/** The steps a handler needs, so a test can drive it with a fake. */
export interface EvidenceRunStep {
  run<T>(id: string, fn: () => Promise<T>): Promise<T>;
}

export async function evidenceRunHandler({
  event,
  step,
  deps = evidenceStepDeps,
}: {
  event: { data?: Record<string, unknown> };
  step: EvidenceRunStep;
  deps?: EvidenceStepDeps;
}) {
  const runId = event.data?.runId;
  if (typeof runId !== 'string' || !UUID.test(runId)) return { skipped: 'invalid_payload' };
  for (let i = 0; i < EVIDENCE_RUN_MAX_STEPS; i += 1) {
    const result = await step.run(`evidence-${i}`, async () => {
      try {
        return await systemEvidenceStep(runId, deps);
      } catch (error) {
        // A SharePoint refusal (such as a token that cannot refresh) stops the run at once, with the
        // reason on the page; a retry would only meet the same refusal.
        if ((error as { reconnect?: unknown } | null)?.reconnect) {
          await systemFailEvidenceRun(runId, error);
          return { done: true, status: 'failed' as const };
        }
        throw error;
      }
    });
    if (result.done) return { runId, status: result.status };
  }
  await step.run('too-many-steps', () => systemFailEvidenceRun(runId, 'The run took too many steps. Resume it to carry on.'));
  return { runId, status: 'failed' };
}

export const complianceEvidenceRun = inngest.createFunction(
  {
    id: 'compliance-evidence-run',
    retries: 2,
    concurrency: { limit: 1, key: 'event.data.runId' },
    onFailure: async ({ event, error }) => {
      const runId = (event.data.event.data as { runId?: unknown })?.runId;
      if (typeof runId === 'string') await systemFailEvidenceRun(runId, error);
    },
  },
  { event: EVIDENCE_RUN_EVENT },
  async ({ event, step }) => evidenceRunHandler({ event: event as { data?: Record<string, unknown> }, step: step as unknown as EvidenceRunStep }),
);

/** The job's steps in this process, one after another, for when Inngest is missing. Never throws. */
export async function runEvidenceInline(runId: string, deps: EvidenceStepDeps = evidenceStepDeps): Promise<void> {
  try {
    for (let i = 0; i < EVIDENCE_RUN_MAX_STEPS; i += 1) {
      if ((await systemEvidenceStep(runId, deps)).done) return;
    }
    await systemFailEvidenceRun(runId, 'The run took too many steps. Resume it to carry on.');
  } catch (error) {
    console.error('[compliance-evidence] inline run failed', runId, error instanceof Error ? error.message.slice(0, 200) : error);
    await systemFailEvidenceRun(runId, error).catch((inner) => console.error('[compliance-evidence] failure not recorded', inner));
  }
}

/** True when this process can hand an event to Inngest (an event key, or a local dev server). */
function inngestCanSend(): boolean {
  return Boolean(process.env.INNGEST_EVENT_KEY?.trim() || process.env.INNGEST_DEV?.trim());
}

/**
 * Hands a started or resumed run to the job, or runs it in this process when Inngest is missing or
 * refuses the event. A route passes Next's `after`, so the inline run continues once the response
 * is sent; elsewhere the run is simply not awaited.
 */
export async function queueEvidenceRun(
  runId: string,
  schedule: (task: () => Promise<void>) => void = (task) => {
    void task();
  },
): Promise<'queued' | 'inline'> {
  if (inngestCanSend()) {
    try {
      await inngest.send({ name: EVIDENCE_RUN_EVENT, data: { runId } });
      return 'queued';
    } catch (error) {
      console.warn('[compliance-evidence] inngest unavailable; running inline', error instanceof Error ? error.message.slice(0, 200) : error);
    }
  }
  schedule(() => runEvidenceInline(runId));
  return 'inline';
}
