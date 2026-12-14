'use client';

import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { FilterSelect } from '@/components/ui/native-select';
import { Chip } from '@/components/ui/spectrum-chip';
import { apiFetch } from '@/lib/projects/engagements-db';
import { errorMessage, toastError, toastSuccess } from '@/lib/toast-errors';
import type { ObligationParams, ObligationProfileSource } from '@/lib/compliance/obligation-profile';
import type { EngagementObligationsState, ObligationProfileViewRow } from '@/db/repositories/engagement-obligations';
import { useProjectOnboarding } from '@/views/onboarding/use-project-onboarding';
import type { OnboardingStepProps } from '@/views/onboarding/types';

type Choice = 'default' | 'include' | 'exclude';
type Draft = { choice: Choice; dueDay: string; state: string; from: string };

const CHOICES: Array<{ value: Choice; label: string }> = [
  { value: 'default', label: 'Default' },
  { value: 'include', label: 'Include' },
  { value: 'exclude', label: 'Exclude' },
];

const SOURCE_WORD: Record<ObligationProfileSource, string> = {
  profile: 'set by hand',
  registrations: 'from registrations',
  tracker: 'from the tracker',
};

const FREQUENCY_WORD: Record<string, string> = {
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  'half-yearly': 'Half-yearly',
  annual: 'Annual',
  'one-time': 'One-time',
};

const apiPath = (engagementId: string) => `/api/engagements/${encodeURIComponent(engagementId)}/obligations`;

function draftOf(row: ObligationProfileViewRow): Draft {
  return {
    choice: row.mode ?? 'default',
    dueDay: row.mode && row.params.dueDay ? String(row.params.dueDay) : '',
    state: row.mode ? row.params.state ?? '' : '',
    from: row.mode ? row.params.from ?? '' : '',
  };
}

function paramsOf(row: ObligationProfileViewRow, d: Draft): ObligationParams {
  const out: ObligationParams = {};
  const day = Number(d.dueDay);
  if (row.paramFields.dueDay && d.dueDay.trim() && Number.isInteger(day) && day >= 1 && day <= 31) out.dueDay = day;
  if (row.paramFields.state && d.state.trim()) out.state = d.state.trim();
  if (row.paramFields.from && d.from) out.from = d.from;
  return out;
}

const sameDraft = (a: Draft, b: Draft) => a.choice === b.choice && a.dueDay === b.dueDay && a.state === b.state && a.from === b.from;

/** The project's compliance profile: the list, and the three writes the step makes. */
function useObligationProfile(engagementId: string) {
  const queryClient = useQueryClient();
  const key = ['engagement-obligations', engagementId] as const;
  const query = useQuery({
    queryKey: key,
    queryFn: () => apiFetch<EngagementObligationsState>(apiPath(engagementId), { fallbackError: 'Could not load the compliance profile.' }),
    staleTime: 10_000,
  });
  const put = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      apiFetch<EngagementObligationsState>(apiPath(engagementId), {
        method: 'PUT',
        body: JSON.stringify(body),
        fallbackError: 'Could not save the compliance profile.',
      }),
    onSuccess: (data) => queryClient.setQueryData(key, data),
  });
  return { profile: query.data ?? null, isLoading: query.isLoading, error: query.error, put };
}

/** "On" or "Off", with why: the default, a profile row and where it came from, or a replacement. */
function ResultChip({ row }: { row: ObligationProfileViewRow }) {
  if (row.effectiveOn) {
    const why = row.mode === 'include' && row.source ? SOURCE_WORD[row.source] : 'default';
    return <Chip tone="ok">{`On, ${why}`}</Chip>;
  }
  if (row.supersededBy.length) return <Chip tone="idle">Replaced</Chip>;
  const why = row.mode === 'exclude' && row.source ? SOURCE_WORD[row.source] : row.optIn ? 'opt-in' : 'default';
  return <Chip tone="idle">{`Off, ${why}`}</Chip>;
}

/**
 * Step 3, Compliance profile: which filings this client carries. Each obligation the legal form
 * allows is listed with its default (the questionnaire, and opt-in filings off), and admins and
 * managers include or exclude it and set its due day, state or switch date. Saving changes the
 * profile only; "Rebuild calendar" then rebuilds the periods. Leads see the profile.
 */
export function ProfileStep({ engagementId, onboarding, canEdit }: OnboardingStepProps) {
  const { profile, isLoading, error, put } = useObligationProfile(engagementId);
  const { buildCalendar, change } = useProjectOnboarding(engagementId);

  if (isLoading) return <p className="text-[13px] text-ink-muted">Loading the compliance profile…</p>;
  if (!profile) return <p className="text-[13px] text-ink-muted">{error ? errorMessage(error) : 'The compliance profile is not available.'}</p>;

  // Keyed on the stored rows, so the form starts again from what was saved.
  const version = profile.rows.map((r) => `${r.obligationId}:${r.mode}:${r.updatedAt ?? ''}`).join('|');
  return (
    <ProfileEditor
      key={version}
      profile={profile}
      editable={profile.canEdit}
      canBuild={canEdit && Boolean(onboarding.incorporationDate)}
      compliancesStart={onboarding.startPoint === 'compliances'}
      saving={put.isPending}
      building={buildCalendar.isPending}
      onSave={async (rows, reset) => {
        try {
          if (rows.length) await put.mutateAsync({ action: 'set', rows });
          if (reset.length) await put.mutateAsync({ action: 'reset', obligationIds: reset });
          toastSuccess('Compliance profile saved', `${rows.length + reset.length} changed. Rebuild the calendar to apply it.`);
          change.mutate({ action: 'step', key: 'profile', status: 'done', note: `${rows.length + reset.length} compliances changed.` });
        } catch (err) {
          toastError('Could not save the compliance profile', errorMessage(err));
        }
      }}
      onFromRegistrations={() =>
        put.mutate(
          { action: 'fromRegistrations' },
          {
            onSuccess: () => toastSuccess('Profile updated', 'The registrations held now decide their filings.'),
            onError: (err) => toastError('Could not apply the registrations', errorMessage(err)),
          },
        )
      }
      onRebuild={() =>
        buildCalendar.mutate(undefined, {
          onSuccess: (data) => {
            const periods = data.calendar.reduce((n, c) => n + c.total, 0);
            toastSuccess('Calendar rebuilt', `${periods} periods across ${data.calendar.length} obligations.`);
          },
          onError: (err) => toastError('Could not rebuild the calendar', errorMessage(err)),
        })
      }
    />
  );
}

function ProfileEditor({
  profile,
  editable,
  canBuild,
  compliancesStart,
  saving,
  building,
  onSave,
  onFromRegistrations,
  onRebuild,
}: {
  profile: EngagementObligationsState;
  editable: boolean;
  canBuild: boolean;
  compliancesStart: boolean;
  saving: boolean;
  building: boolean;
  onSave: (rows: Array<{ obligationId: string; mode: 'include' | 'exclude'; params: ObligationParams }>, reset: string[]) => void;
  onFromRegistrations: () => void;
  onRebuild: () => void;
}) {
  const initial = useMemo(() => Object.fromEntries(profile.view.map((r) => [r.obligationId, draftOf(r)] as const)), [profile.view]);
  const [drafts, setDrafts] = useState<Record<string, Draft>>(initial);
  const [showAll, setShowAll] = useState(false);

  const changed = profile.view.filter((r) => !sameDraft(drafts[r.obligationId]!, initial[r.obligationId]!));
  const set = (id: string, patch: Partial<Draft>) => setDrafts((prev) => ({ ...prev, [id]: { ...prev[id]!, ...patch } }));

  // Leads and anyone else who cannot edit see only the obligations the profile or the default turns on.
  const visible = profile.view.filter((r) => showAll || r.effectiveOn || r.mode || (editable && r.optIn) || changed.includes(r));
  const areas = [...new Set(visible.map((r) => r.complianceArea))];

  const save = () => {
    const rows = changed
      .filter((r) => drafts[r.obligationId]!.choice !== 'default')
      .map((r) => ({ obligationId: r.obligationId, mode: drafts[r.obligationId]!.choice as 'include' | 'exclude', params: paramsOf(r, drafts[r.obligationId]!) }));
    const reset = changed.filter((r) => drafts[r.obligationId]!.choice === 'default' && r.mode).map((r) => r.obligationId);
    onSave(rows, reset);
  };

  return (
    <div className="space-y-3">
      <p className="text-[13px] text-ink-muted">
        Default filings follow the legal form and the questionnaire. Opt-in filings such as Softex, STPI MPR, professional tax, NPS and
        the separate 24Q and 26Q returns are off until included. Including a separate TDS return replaces the general quarterly return.
      </p>

      <table className="w-full text-[13px]">
        <thead>
          <tr className="text-left text-[12px] text-ink-muted">
            <th className="pb-2 font-medium">Compliance</th>
            <th className="pb-2 font-medium">Now</th>
            {editable ? <th className="pb-2 font-medium">Profile</th> : null}
            <th className="pb-2 font-medium">Settings</th>
          </tr>
        </thead>
        {areas.map((area) => (
          <tbody key={area} className="divide-y divide-line-soft">
            <tr>
              <th colSpan={editable ? 4 : 3} className="pb-1 pt-3 text-left text-[12px] font-medium uppercase tracking-[0.04em] text-ink-muted">
                {area}
              </th>
            </tr>
            {visible
              .filter((r) => r.complianceArea === area)
              .map((r) => {
                const d = drafts[r.obligationId]!;
                const settable = editable && d.choice === 'include';
                return (
                  <tr key={r.obligationId}>
                    <td className="py-2 pr-3 align-top">
                      <div className="font-medium text-ink">{r.particular}</div>
                      <div className="text-[12px] text-ink-muted">
                        {FREQUENCY_WORD[r.frequency] ?? r.frequency}
                        {r.applicabilityNote ? ` · ${r.applicabilityNote}` : ''}
                        {r.supersededBy.length ? ` · replaced by ${r.supersededBy.join(', ')}${r.effectiveOn ? ' from its switch date' : ''}` : ''}
                      </div>
                      {r.note ? <div className="text-[12px] text-ink-muted">{r.note}</div> : null}
                    </td>
                    <td className="py-2 pr-3 align-top">
                      <ResultChip row={r} />
                    </td>
                    {editable ? (
                      <td className="py-2 pr-3 align-top">
                        <FilterSelect
                          aria-label={`${r.particular}: profile`}
                          value={d.choice}
                          onChange={(e) => set(r.obligationId, { choice: e.target.value as Choice })}
                          options={CHOICES.map((c) =>
                            c.value === 'default' ? { value: c.value, label: `Default (${r.defaultOn ? 'on' : 'off'})` } : c,
                          )}
                        />
                      </td>
                    ) : null}
                    <td className="py-2 align-top">
                      <div className="flex flex-wrap items-center gap-2">
                        {r.paramFields.dueDay ? (
                          settable ? (
                            <Input
                              type="number"
                              min={1}
                              max={31}
                              value={d.dueDay}
                              placeholder="Due day"
                              onChange={(e) => set(r.obligationId, { dueDay: e.target.value })}
                              aria-label={`${r.particular}: due day of the next month`}
                              className="h-control-sm w-24 text-[13px]"
                            />
                          ) : r.params.dueDay ? (
                            <span className="text-ink-muted">Due day {r.params.dueDay}</span>
                          ) : null
                        ) : null}
                        {r.paramFields.state ? (
                          settable ? (
                            <Input
                              value={d.state}
                              placeholder="State"
                              maxLength={60}
                              onChange={(e) => set(r.obligationId, { state: e.target.value })}
                              aria-label={`${r.particular}: state`}
                              className="h-control-sm w-36 text-[13px]"
                            />
                          ) : r.params.state ? (
                            <span className="text-ink-muted">{r.params.state}</span>
                          ) : null
                        ) : null}
                        {r.paramFields.from ? (
                          settable ? (
                            <Input
                              type="date"
                              value={d.from}
                              onChange={(e) => set(r.obligationId, { from: e.target.value })}
                              aria-label={`${r.particular}: first due date it covers`}
                              title="The first due date this return covers. Empty replaces the general return from the start, unless filed general returns set a later date."
                              className="h-control-sm w-40 text-[13px]"
                            />
                          ) : r.params.from ? (
                            <span className="text-ink-muted">From {r.params.from}</span>
                          ) : null
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
          </tbody>
        ))}
      </table>

      <div className="flex items-center gap-2 text-[12.5px] text-ink-muted">
        <Checkbox id="onboarding-profile-all" checked={showAll} onCheckedChange={(v) => setShowAll(v === true)} />
        <label htmlFor="onboarding-profile-all">Show every filing the legal form allows</label>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        {editable ? (
          <Button onClick={save} disabled={saving || changed.length === 0}>
            {saving ? 'Saving…' : changed.length ? `Save profile (${changed.length})` : 'Save profile'}
          </Button>
        ) : null}
        {editable && compliancesStart ? (
          <Button variant="outline" onClick={onFromRegistrations} disabled={saving}>
            Use registrations held
          </Button>
        ) : null}
        {canBuild ? (
          <Button variant="outline" onClick={onRebuild} disabled={building || saving || changed.length > 0}>
            {building ? 'Rebuilding…' : 'Rebuild calendar'}
          </Button>
        ) : null}
        {!editable ? <span className="text-[12px] text-ink-muted">Admins and managers change the profile.</span> : null}
        {editable && changed.length > 0 ? <span className="text-[12px] text-ink-muted">Save the profile before rebuilding.</span> : null}
      </div>
    </div>
  );
}
