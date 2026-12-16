import type { GenerateInstancesInput } from '@/lib/compliance/generate-instances';
import type { ComplianceInstance } from '@/lib/compliance/types';
import type { ScopeUnit } from './scope';
import type { BranchRegistrationRow } from './types';

/**
 * The extra generator runs for a client's branches. The company's own run is unchanged; each extra
 * state and each extra branch gets one more run of the same pure generator, with:
 *  - a profile that switches the unit's own filings on or off (the other obligations are dropped
 *    after the run, so the company's filings are never copied);
 *  - its start date: the day its first branch opened, or the registration date where one is held;
 *  - the state's settings, such as the professional tax due day.
 * Every row is tagged with the unit's key. A unit whose branches have all closed keeps only the
 * periods that started on or before the closing day.
 */
export interface BranchRun {
  key: string;
  input: GenerateInstancesInput;
  keep: ReadonlySet<string>;
  closedOn: string | null;
}

function later(a: string | null | undefined, b: string | null | undefined): string | null {
  if (!a) return b ?? null;
  if (!b) return a;
  return a > b ? a : b;
}

function registeredOn(regs: readonly BranchRegistrationRow[], key: string, item: string): string | null {
  const row = regs.find((r) => r.scopeKey === key && r.item === item && (r.status === 'held' || r.status === 'applied'));
  return row?.registeredOn ?? null;
}

export function branchRuns(base: GenerateInstancesInput, units: readonly ScopeUnit[], registrations: readonly BranchRegistrationRow[]): BranchRun[] {
  const runs: BranchRun[] = [];
  for (const unit of units) {
    const on = unit.lines.filter((l) => l.on);
    if (on.length === 0) continue;
    const start = later(base.triggers.incorporationDate ?? null, unit.startOn);
    const triggers = {
      ...base.triggers,
      incorporationDate: start ?? base.triggers.incorporationDate,
      gstRegistrationDate: registeredOn(registrations, unit.key, 'gst') ?? start,
      ptRegistrationDate: registeredOn(registrations, unit.key, 'pt') ?? start,
    };
    runs.push({
      key: unit.key,
      input: {
        ...base,
        triggers,
        profile: unit.lines.map((l) => (l.on ? { obligationId: l.obligationId, mode: 'include' as const, params: l.params } : { obligationId: l.obligationId, mode: 'exclude' as const })),
      },
      keep: new Set(on.map((l) => l.obligationId)),
      closedOn: unit.closedOn,
    });
  }
  return runs;
}

/** One run's rows: only the unit's own filings, cut at the closing day, tagged with its key. */
export function branchRunRows(run: BranchRun, generated: readonly ComplianceInstance[]): ComplianceInstance[] {
  return generated
    .filter((row) => run.keep.has(row.obligationId))
    .filter((row) => !run.closedOn || (row.periodStart ?? row.dueDate) <= run.closedOn)
    .map((row) => ({ ...row, branchKey: run.key }));
}
