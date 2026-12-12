import { inngest } from './client';
import {
  systemGenerateComplianceInstances,
  systemListComplianceNudges,
} from '@/db/repositories/compliance';
import { resolveEngagementRecipients } from '@/db/repositories/engagement-recipients';
import { queueWhatsAppSends } from '@/lib/notify/send-whatsapp';
import { systemGetRemindDays } from '@/db/repositories/notification-prefs';
import { dueNudgeToday } from '@/lib/notify/reminder-days';
import { withRunNow } from '@/jobs/dev-controls';
import { COMPLIANCE_REGENERATE_EVENT } from '@/lib/compliance/regenerate-event';

/**
 * Scheduled: expand compliance obligations into dated instances.
 * Replaces the old client-side compliance-store.ts localStorage cache.
 *
 * Persistence and access control live in
 * `src/db/repositories/compliance.ts` (`systemGenerateComplianceInstances`).
 * Pure date math lives in `src/lib/compliance/generate-instances.ts`.
 */
export const complianceGenerate = inngest.createFunction(
  { id: 'compliance-generate' },
  withRunNow('compliance-generate', '0 6 * * *'), // daily 06:00
  async ({ step }) => {
    const result = await step.run('generate-instances', async () => {
      return systemGenerateComplianceInstances(new Date());
    });

    await step.run('log-digest', async () => {
      // Email digest lands later; console is enough for local/Inngest verification.
      console.log('[compliance-generate] digest', {
        engagements: result.engagements,
        generated: result.generated,
        upserted: result.upserted,
        byEngagement: result.digest,
      });
      return { logged: true };
    });

    /**
     * WhatsApp nudges for the deadlines that just entered their window.
     * Runs after generation so a freshly created instance is eligible the same
     * day. Every enqueue carries a deterministic id keyed on the instance and
     * the recipient, so a re-run cannot message anyone twice.
     *
     * Due reminders go to clients, on each client's own reminder days when they chose some
     * (notification_prefs.remind_days), else on the default days (monthly 5, quarterly 7).
     * Overdue also goes to the project leads.
     */
    const nudges = await step.run('queue-whatsapp-nudges', async () => {
      const rows = await systemListComplianceNudges(new Date());
      let queued = 0;

      for (const row of rows) {
        const recipients = await resolveEngagementRecipients(row.engagementDbId);
        if (!recipients) continue;

        const allClients =
          recipients.clients.length > 0
            ? recipients.clients
            : recipients.client
              ? [recipients.client]
              : [];
        let clients = allClients;
        if (row.kind !== 'compliance_overdue') {
          const own = await systemGetRemindDays(allClients.map((c) => c.userId));
          clients = allClients.filter((c) => dueNudgeToday(own.get(c.userId), row.frequency, row.daysToDue));
        }

        const leads =
          row.kind === 'compliance_overdue'
            ? recipients.leads.length > 0
              ? recipients.leads
              : recipients.lead
                ? [recipients.lead]
                : []
            : [];

        const variables = {
          companyName: row.companyName,
          obligationName: row.obligationName,
          dueDate: row.dueDate,
        };

        const targets = [...clients, ...leads];
        await queueWhatsAppSends(
          targets.map((party) => ({
            engagementId: recipients.appId,
            recipientProfileId: party.userId,
            event: row.kind,
            variables,
            dedupeId: `wa-${row.kind}-${row.instanceId}-${party.userId}`,
            // Q8: a due reminder is "act now" only on the day itself; overdue always is.
            daysToDue: row.daysToDue,
          })),
        );
        queued += targets.length;
      }

      return { scanned: rows.length, queued };
    });

    return { ...result, nudges };
  },
);

/**
 * On demand: regenerate one engagement's compliance periods right after it changes (created, the
 * questionnaire saved or cleared, the expected COI date or the track-from month set), so the
 * Obligations tab and the calendar do not wait for the 06:00 run. It writes periods only; it sends
 * no messages. Without Inngest keys (production today) `requestComplianceRegenerate` runs the same
 * call inline instead (`src/lib/compliance/regenerate-event.ts`).
 */
export const complianceRegenerate = inngest.createFunction(
  { id: 'compliance-regenerate', concurrency: { limit: 1, key: 'event.data.engagementDbId' } },
  { event: COMPLIANCE_REGENERATE_EVENT },
  async ({ event, step }) => {
    const engagementDbId = String(event.data?.engagementDbId ?? '');
    if (!engagementDbId) return { skipped: 'no engagement' };
    return step.run('generate-instances', async () => {
      const result = await systemGenerateComplianceInstances(new Date(), { engagementDbId });
      return { generated: result.generated, reconciled: result.reconciled };
    });
  },
);
