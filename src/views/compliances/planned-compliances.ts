import type { ComplianceFiling } from '@/data/compliance';
import type { Engagement } from '@/data/engagements';
import type { ChecklistItemStateSlice } from '@/lib/checklist/checklist-state-key';
import { computeAllFilings } from '@/lib/compliance/compliance-store';

/** One statutory filing a company will owe once it is incorporated. */
export interface PlannedFiling {
  filing: string;
  authority: string;
  frequency: ComplianceFiling['frequency'];
  /** The first due date, projected from the expected COI date; null while that date is not set. */
  firstDue: string | null;
}

/**
 * The statutory filings of a company that is not incorporated yet, each once, soonest first.
 * The same generator as the live calendar dates them from the expected COI date. Without that
 * date the filings are still listed (projected from `today` only to learn which apply) and carry
 * no due date.
 */
export function plannedCompliances(
  engagement: Engagement,
  checklistState: Record<string, ChecklistItemStateSlice>,
  today: string,
): { coiOn: string | null; rows: PlannedFiling[] } {
  const coiOn = engagement.expectedCoiOn?.trim().slice(0, 10) || null;
  const dated: Engagement = coiOn ? engagement : { ...engagement, expectedCoiOn: today };
  const first = new Map<string, ComplianceFiling>();
  for (const filing of computeAllFilings([dated], { [engagement.id]: checklistState })) {
    if (!first.has(filing.filing)) first.set(filing.filing, filing);
  }
  const rows = [...first.values()].map((f) => ({
    filing: f.filing,
    authority: f.authority,
    frequency: f.frequency,
    firstDue: coiOn ? f.nextDue.slice(0, 10) : null,
  }));
  return { coiOn, rows };
}
