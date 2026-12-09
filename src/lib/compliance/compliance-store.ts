/**
 * Client-side compliance helpers.
 *
 * Persistence moved to Postgres via the Inngest job
 * (`src/jobs/compliance-generate.ts` → `systemGenerateComplianceInstances`).
 * This module only expands instances in-memory for UI hooks using the same
 * pure generator — no localStorage. Its input comes from the same builder as the
 * job's (`engagement-generator-input.ts`), so the two copies stay in step.
 */
import type { ComplianceFiling } from '@/data/compliance';
import type { Engagement } from '@/data/engagements';
import type { ChecklistItemStateSlice } from '@/lib/checklist/checklist-state-key';
import { engagementGeneratorInput } from '@/lib/compliance/engagement-generator-input';
import { generateComplianceInstances } from '@/lib/compliance/generate-instances';
import { withCalendarChanges, type CalendarChange } from '@/lib/watch/calendar-proposal';

export function computeAllFilings(
  engagements: Engagement[],
  checklistStates: Record<string, Record<string, ChecklistItemStateSlice>>,
  calendarChanges: readonly CalendarChange[] = [],
): ComplianceFiling[] {
  const out: ComplianceFiling[] = [];

  for (const engagement of engagements) {
    // Before the certificate the calendar is projected from the expected COI date, as the job does.
    const input = engagementGeneratorInput({
      engagement,
      checklistState: checklistStates[engagement.id] ?? {},
      ownerId: engagement.internId,
    });
    if (!input) continue;

    const instances = withCalendarChanges(generateComplianceInstances(input), calendarChanges);

    for (const instance of instances) {
      out.push({
        id: instance.id,
        engagementId: instance.engagementId,
        filing: instance.filing,
        authority: instance.authority,
        frequency: instance.frequency,
        nextDue: instance.dueDate,
        ownerId: instance.ownerId,
        status: instance.status,
        penaltyRisk: instance.penaltyRisk,
        periodLabel: instance.periodLabel,
        fyLabel: instance.fyLabel,
      });
    }
  }

  return out.sort((a, b) => a.nextDue.localeCompare(b.nextDue));
}

