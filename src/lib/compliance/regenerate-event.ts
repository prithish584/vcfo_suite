import 'server-only';
import { inngest } from '@/jobs/client';

/** Inngest event that regenerates one engagement's compliance periods (`complianceRegenerate`). */
export const COMPLIANCE_REGENERATE_EVENT = 'compliance/engagement.changed';

/** How the regeneration went: sent to the job, run in this process, or failed (logged). */
export type ComplianceRegenerateOutcome = 'queued' | 'inline' | 'failed';

/**
 * True when this process can hand an event to Inngest: an event key is set, or `INNGEST_DEV` points
 * the SDK at a local dev server. Production has neither today, so `inngest.send` would only throw.
 */
function inngestCanSend(): boolean {
  return Boolean(process.env.INNGEST_EVENT_KEY?.trim() || process.env.INNGEST_DEV?.trim());
}

/**
 * Runs the one-engagement generation in this process, as the `compliance-regenerate` job would.
 * It writes periods only and sends no messages. It never throws.
 */
async function regenerateInline(engagementDbId: string): Promise<ComplianceRegenerateOutcome> {
  try {
    const { systemGenerateComplianceInstances } = await import('@/db/repositories/compliance');
    await systemGenerateComplianceInstances(new Date(), { engagementDbId });
    return 'inline';
  } catch (err) {
    console.error('[compliance-regenerate] inline run failed', engagementDbId, err);
    return 'failed';
  }
}

/**
 * Regenerates one engagement's compliance calendar after it changed. Never throws: the change that
 * prompted it is already saved, and the 06:00 run catches up where that run exists.
 *
 * Production has no Inngest keys, so the job would never run there. When the keys are missing, or
 * `inngest.send` fails, the generation runs inline instead, as the Ask agent and fill runs do, and the
 * caller waits for it so the calendar is current when the request returns.
 */
export async function requestComplianceRegenerate(engagementDbId: string): Promise<ComplianceRegenerateOutcome> {
  if (!inngestCanSend()) return regenerateInline(engagementDbId);
  try {
    await inngest.send({ name: COMPLIANCE_REGENERATE_EVENT, data: { engagementDbId } });
    return 'queued';
  } catch (err) {
    console.warn(
      '[compliance-regenerate] inngest unavailable; running inline',
      engagementDbId,
      err instanceof Error ? err.message.slice(0, 200) : err,
    );
    return regenerateInline(engagementDbId);
  }
}
