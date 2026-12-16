'use client';

import { useQuery } from '@tanstack/react-query';
import { useApp } from '@/context/AppContext';
import type { Engagement } from '@/data/engagements';
import type { ChecklistStepGate } from '@/lib/checklist/checklist-step-gate';
import { isAdminOrManager } from '@/lib/auth';
import { internOverviewNow, internOverviewPhases } from '@/lib/intern/intern-overview-progress';

/**
 * Parts of the staff client record head, shared by the lead's record and the manager and admin
 * record. `RecordMetaLine`: "Manager <name>" and "Project lead <name>" for managers and admins;
 * changing either lives in the one actions button (`ProjectActionsMenu`).
 */

type ManagerOption = { id: string; name: string };

function useManagers(enabled: boolean) {
  return useQuery({
    queryKey: ['admin-managers'],
    enabled,
    queryFn: async (): Promise<ManagerOption[]> => {
      const res = await fetch('/api/admin/managers');
      const body = (await res.json().catch(() => ({}))) as { managers?: ManagerOption[] };
      return res.ok ? body.managers ?? [] : [];
    },
    staleTime: 5 * 60_000,
  });
}

export function RecordMetaLine({ engagement }: { engagement: Engagement }) {
  const { user, teamMembers } = useApp();
  const staffLead = isAdminOrManager(user?.role);
  const managers = useManagers(staffLead);
  // A lead's own record names only the client (prototype: `portal !== "lead"`), so it has no line.
  if (!staffLead) return null;

  const lead = teamMembers.find((m) => m.id === engagement.internId);
  const manager = engagement.managerId ? managers.data?.find((m) => m.id === engagement.managerId) : undefined;

  return (
    <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-[13.5px] text-ink-muted">
      {manager ? (
        <>
          <span>
            Manager <b className="font-medium text-ink">{manager.name}</b>
          </span>
          <span aria-hidden>·</span>
        </>
      ) : null}
      <span>
        Project lead <b className="font-medium text-ink">{lead?.name ?? 'Unassigned'}</b>
      </span>
    </p>
  );
}

const REG_PHASE = 'registration-phase-4';

/**
 * A step's place on the record, counted across the phases as the prototype counts them: "Step 13"
 * of the 14 steps before the certificate or of all 25, and "Reg-n" for a registration.
 */
export function recordStepPlace(id: string): { n: number; code: string; of: number; registration: boolean } | null {
  const phases = internOverviewPhases();
  const pre = phases.filter((p) => p.id.startsWith('pre-inc')).reduce((n, p) => n + p.items.length, 0);
  const steps = phases.filter((p) => p.id !== REG_PHASE).reduce((n, p) => n + p.items.length, 0);
  let before = 0;
  for (const p of phases) {
    const i = p.items.findIndex((it) => it.id === id);
    if (i >= 0) {
      if (p.id === REG_PHASE) return { n: i + 1, code: `Reg-${i + 1}`, of: p.items.length, registration: true };
      const n = before + i + 1;
      return { n, code: `Step ${n}`, of: n <= pre ? pre : steps, registration: false };
    }
    before += p.items.length;
  }
  return null;
}

/**
 * The count on the record's first tab: "13/14" while the steps run, "21/25" once incorporated.
 * Post-incorporation steps switched off on the Scope tab (`hidden`) leave the count.
 */
export function recordOverviewCount(gates: Record<string, ChecklistStepGate>, hidden?: ReadonlySet<string> | null): string {
  const now = internOverviewNow(gates);
  const place = now ? recordStepPlace(now.item.id) : null;
  const pre = internOverviewPhases().filter((p) => p.id.startsWith('pre-inc')).reduce((n, p) => n + p.items.length, 0);
  if (place && !place.registration && place.n <= pre) return `${place.n}/${pre}`;
  const phases = internOverviewPhases().filter((p) => p.id !== REG_PHASE);
  const items = phases.flatMap((p) => p.items).filter((it) => !hidden?.has(it.id));
  return `${items.filter((it) => gates[it.id]?.kind === 'done').length}/${items.length}`;
}
