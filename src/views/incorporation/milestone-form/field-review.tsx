'use client';

import { isLeadOnlyField } from '@/lib/incorporation/pre-inc-direct-flow';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Chip, type ChipTone } from '@/components/ui/spectrum-chip';
import { useApp } from '@/context/AppContext';
import { clientFieldAskChip, fieldStatePresentation, type StepFieldAction, type StepFieldState } from '@/lib/steps/field-states';
import { stepFieldStatesKey, useStepFieldStates } from '@/hooks/use-step-field-states';
import { errorMessage, toastError } from '@/lib/toast-errors';

/**
 * PER-FIELD REVIEW on a staff step page (prototype step Forms tab, S-496 to S-499).
 *
 * Each field shows a 104px chip ("Asked · 3d", "Review", "Accepted", "Sent back") at the right of
 * its label, and nothing when the field is not asked. There is no mark before the label: the old
 * outlined square looked like a checkbox, and project leads kept clicking it. A field under
 * review keeps its "Accept" and "Reject" pair here. Asking, reminding and asking again moved to
 * the step's one Ask client button beside Submit (`StepAskClient`, Dec 2026: "remove the Ask
 * client on every field"). The data is `step_field_states` through
 * `/api/engagements/:id/field-states`, which scopes by role; one query per step feeds every
 * field. A client session sees no actions; a field SBC asked for shows the chip
 * "Asked by SBC · 3d", and a field sent back shows "Please correct" (`clientFieldAskChip`).
 */

const CHIP_TONE: Record<StepFieldState['state'], ChipTone> = { asked: 'teal', answered: 'warn', approved: 'ok', sent_back: 'bad' };

const STAFF = new Set(['super_admin', 'admin', 'manager', 'intern']);

function useViewer(): { staff: boolean; client: boolean } {
  const { user } = useApp();
  return { staff: Boolean(user?.role && STAFF.has(user.role)), client: user?.role === 'client' };
}

function useFieldState(engagementId: string | undefined, itemId: string, fieldId: string) {
  const { staff, client } = useViewer();
  const q = useStepFieldStates(engagementId, itemId, staff || client);
  return { staff, client, loaded: q.isSuccess, state: q.data?.find((s) => s.fieldId === fieldId) ?? null };
}

/** The chip and the state's actions at the right of a field's label. */
export function FieldReviewControls({
  engagementId,
  itemId,
  fieldId,
  label,
}: {
  engagementId?: string;
  itemId: string;
  fieldId: string;
  label: string;
}) {
  const queryClient = useQueryClient();
  const { staff, client, loaded, state } = useFieldState(engagementId, itemId, fieldId);
  const run = useMutation({
    mutationFn: async (action: StepFieldAction) => {
      const res = await fetch(`/api/engagements/${encodeURIComponent(engagementId!)}/field-states`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ itemId, fieldId, action, label }),
      });
      const out = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !out.ok) throw new Error(out.error || 'Could not save');
      return action;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: stepFieldStatesKey(engagementId!, itemId) });
    },
    onError: (err) => toastError('Could not update the field', errorMessage(err)),
  });
  if (client && engagementId && loaded) {
    const ask = clientFieldAskChip(state);
    return ask ? (
      <Chip tone={ask.tone} className="flex-none">
        {ask.label}
      </Chip>
    ) : null;
  }
  if (!staff || !engagementId || !loaded) return null;
  // The project lead's own fields (Part A NIC codes) are never asked of the client.
  if (isLeadOnlyField(itemId, fieldId)) return null;

  const p = fieldStatePresentation(state);
  const busy = run.isPending;
  const btn = 'h-7 px-2.5 text-[12px]';
  return (
    <span className="flex flex-none items-center gap-1.5">
      {state?.state === 'answered' ? (
        <>
          <Button type="button" size="sm" variant="soft" className={btn} disabled={busy} onClick={() => run.mutate('approve')}>
            Accept
          </Button>
          <Button type="button" size="sm" variant="outline" className={`${btn} text-danger`} disabled={busy} onClick={() => run.mutate('send_back')}>
            Reject
          </Button>
        </>
      ) : null}
      {p.chip ? (
        <Chip fixed tone={CHIP_TONE[state?.state ?? 'asked']}>
          {p.chip}
        </Chip>
      ) : null}
    </span>
  );
}
