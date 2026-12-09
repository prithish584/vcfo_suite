'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { errorMessage, toastError, toastSuccess } from '@/lib/toast-errors';
import {
  HELD_REGISTRATIONS,
  HELD_REGISTRATION_KINDS,
  type HeldRegistration,
  type HeldRegistrationKind,
} from '@/lib/projects/start-point';
import { showDay, todayIst } from '@/views/onboarding/format';
import { useProjectOnboarding } from '@/views/onboarding/use-project-onboarding';
import type { OnboardingStepProps } from '@/views/onboarding/types';

type Row = { held: boolean; number: string; date: string };

function rowsOf(list: HeldRegistration[]): Record<HeldRegistrationKind, Row> {
  const out = {} as Record<HeldRegistrationKind, Row>;
  for (const kind of HELD_REGISTRATION_KINDS) {
    const reg = list.find((r) => r.kind === kind);
    out[kind] = { held: Boolean(reg), number: reg?.number ?? '', date: reg?.date ?? '' };
  }
  return out;
}

/**
 * Step 2, Registrations held: the registrations the company already has, each with its number and
 * date of registration. Saving records each one as a completed registration step (and the TAN on
 * the certificate step), so the calendar finds its trigger dates. Not needed for an Incorporation
 * start, where SBC does every registration.
 */
export function RegistrationsStep({ engagementId, onboarding, canEdit }: OnboardingStepProps) {
  const { change } = useProjectOnboarding(engagementId);
  const [rows, setRows] = useState(() => rowsOf(onboarding.registrations));
  const started = Boolean(onboarding.onboarding);

  if (onboarding.startPoint === 'incorporation') {
    return <p className="text-[13px] text-ink-muted">Not needed: SBC does every registration for an Incorporation start.</p>;
  }
  if (!started) {
    return <p className="text-[13px] text-ink-muted">Apply the start point first.</p>;
  }

  if (!canEdit) {
    return onboarding.registrations.length ? (
      <ul className="divide-y divide-line-soft text-[13.5px]">
        {onboarding.registrations.map((r) => (
          <li key={r.kind} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2">
            <span className="w-44 font-medium text-ink">{HELD_REGISTRATIONS[r.kind].label}</span>
            <span className="font-mono text-[13px] text-ink">{r.number || '—'}</span>
            <span className="text-ink-muted">{r.date ? `registered ${showDay(r.date)}` : ''}</span>
          </li>
        ))}
      </ul>
    ) : (
      <p className="text-[13px] text-ink-muted">No registrations recorded as held.</p>
    );
  }

  const set = (kind: HeldRegistrationKind, patch: Partial<Row>) => setRows((prev) => ({ ...prev, [kind]: { ...prev[kind], ...patch } }));

  const save = () => {
    const registrations: HeldRegistration[] = HELD_REGISTRATION_KINDS.filter((k) => rows[k].held).map((kind) => ({
      kind,
      ...(rows[kind].number.trim() ? { number: rows[kind].number.trim() } : {}),
      ...(rows[kind].date ? { date: rows[kind].date } : {}),
    }));
    change.mutate(
      {
        action: 'start',
        startPoint: onboarding.startPoint,
        ...(onboarding.incorporationDate ? { incorporationDate: onboarding.incorporationDate } : {}),
        registrations,
      },
      {
        onSuccess: () => toastSuccess('Registrations saved', `${registrations.length} recorded as held.`),
        onError: (err) => toastError('Could not save the registrations', errorMessage(err)),
      },
    );
  };

  return (
    <div className="space-y-3">
      <table className="w-full text-[13px]">
        <thead>
          <tr className="text-left text-[12px] text-ink-muted">
            <th className="w-12 pb-2 font-medium">Held</th>
            <th className="pb-2 font-medium">Registration</th>
            <th className="pb-2 font-medium">Number</th>
            <th className="pb-2 font-medium">Date of registration</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line-soft">
          {HELD_REGISTRATION_KINDS.map((kind) => {
            const row = rows[kind];
            const label = HELD_REGISTRATIONS[kind].label;
            return (
              <tr key={kind}>
                <td className="py-2 align-middle">
                  <Checkbox
                    id={`onboarding-reg-${kind}`}
                    checked={row.held}
                    onCheckedChange={(v) => set(kind, { held: v === true })}
                    aria-label={`${label} held`}
                  />
                </td>
                <td className="py-2 align-middle">
                  <label htmlFor={`onboarding-reg-${kind}`} className="font-medium text-ink">
                    {label}
                  </label>
                </td>
                <td className="py-2 pr-3 align-middle">
                  <Input
                    value={row.number}
                    onChange={(e) => set(kind, { number: e.target.value, held: row.held || Boolean(e.target.value.trim()) })}
                    aria-label={`${label} number`}
                    className="h-control-sm font-mono text-[13px]"
                    maxLength={64}
                  />
                </td>
                <td className="py-2 align-middle">
                  <Input
                    type="date"
                    value={row.date}
                    max={todayIst()}
                    onChange={(e) => set(kind, { date: e.target.value, held: row.held || Boolean(e.target.value) })}
                    aria-label={`${label} date of registration`}
                    className="h-control-sm text-[13px]"
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={save} disabled={change.isPending}>
          {change.isPending ? 'Saving…' : 'Save registrations'}
        </Button>
        <span className="text-[12px] text-ink-muted">A registration step someone already worked on is kept as it is.</span>
      </div>
    </div>
  );
}
