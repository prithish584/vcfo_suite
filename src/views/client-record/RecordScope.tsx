'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { Chip, type ChipTone } from '@/components/ui/spectrum-chip';
import { SpectrumTabs } from '@/components/ui/spectrum-tabs';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { DashSection } from '@/components/dash/DashSection';
import { FilterSelect } from '@/components/ui/native-select';
import { useApp } from '@/context/AppContext';
import { cn } from '@/lib/utils';
import type { Engagement } from '@/data/engagements';
import type { ClientScopeState, ScopeItemRow } from '@/db/repositories/client-scope';
import type { ObligationProfileViewRow } from '@/db/repositories/engagement-obligations';
import { apiFetch } from '@/lib/projects/engagements-db';
import { monthStart, type LinkedFiling, type ScopeSuggestion } from '@/lib/scope/client-scope';
import { errorMessage, toastError, toastSuccess } from '@/lib/toast-errors';
import { RecordQuestionnaire } from '@/views/client-record/RecordQuestionnaire';

/**
 * SCOPE TAB of the client record (owner request 14 Dec 2026): what applies to this client. It holds
 * the compliance questionnaire (which suggests what applies) and a switch for every registration and
 * every compliance, so staff can say, for example, that WebPT has no MSME registration.
 *
 * - An item that is off leaves the client's lists and counts; each list shows "N turned off".
 * - Turning an item off asks for a reason and the month it is off from (this month by default);
 *   periods before that month stay as they are. Turning a registration off lists the filings it
 *   starts, ticked to stop with it, except MSME-1, which may still be due.
 * - The questionnaire suggests each registration (On, Off, or Check when it cannot tell); staff confirm.
 * - Admins and managers switch items. A project lead sees the tab and sends a change request.
 *
 * The tab splits into sub-tabs (Registrations, Post-incorporation, Compliances, Services,
 * Questionnaire, History), each item a small card with its switch, like the Registrations tab boxes
 * (owner request 14 Dec 2026).
 * - Post-incorporation (owner request 14 Dec 2026, decided 16 Dec 2026): one switch for each of the
 *   12 post-incorporation steps. Every step starts on; a step that is off leaves the client's steps,
 *   timeline and counts, and its saved work stays and comes back when it is turned on again.
 *
 * `?tab=questionnaire` links open this tab (`RecordTabs.tsx`).
 */

const apiPath = (engagementId: string) => `/api/engagements/${encodeURIComponent(engagementId)}/scope`;

function useClientScope(engagementId: string) {
  const queryClient = useQueryClient();
  const key = ['client-scope', engagementId] as const;
  const query = useQuery({
    queryKey: key,
    queryFn: () => apiFetch<ClientScopeState>(apiPath(engagementId), { fallbackError: 'Could not load the scope.' }),
    staleTime: 10_000,
  });
  const put = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      apiFetch<ClientScopeState & { ok?: boolean; notified?: number }>(apiPath(engagementId), {
        method: 'PUT',
        body: JSON.stringify(body),
        fallbackError: 'Could not save the change.',
      }),
    onSuccess: (data) => {
      if (data && 'registrations' in data) queryClient.setQueryData(key, data);
      else void queryClient.invalidateQueries({ queryKey: key });
      // The lists read what is off from the engagement, so load the engagements again.
      void queryClient.invalidateQueries({ queryKey: ['engagements'] });
      void queryClient.invalidateQueries({ queryKey: ['engagement-obligations', engagementId] });
    },
  });
  return { scope: query.data ?? null, isLoading: query.isLoading, error: query.error, put };
}

const SUGGESTION_LOOK: Record<ScopeSuggestion, { word: string; tone: ChipTone }> = {
  on: { word: 'Suggested on', tone: 'ok' },
  off: { word: 'Suggested off', tone: 'idle' },
  check: { word: 'Check', tone: 'warn' },
};

function monthLabel(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(`${iso}T00:00:00`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
}

function whenLabel(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}

/** What the popup turns off: one registration (with its filings) or one compliance. */
type OffTarget =
  | { kind: 'registration'; id: string; name: string; linked: LinkedFiling[] }
  | { kind: 'compliance'; id: string; name: string }
  | { kind: 'service'; id: string; name: string }
  | { kind: 'step'; id: string; name: string; warning: string | null; saved: boolean };

/** The popup that turns an item off: reason, the month it is off from, and the filings to stop. */
function TurnOffModal({ target, saving, onClose, onConfirm }: {
  target: OffTarget | null;
  saving: boolean;
  onClose: () => void;
  onConfirm: (input: { note: string; from: string; stopFilings: string[] }) => void;
}) {
  const [note, setNote] = useState('');
  const [month, setMonth] = useState(() => monthStart(new Date()).slice(0, 7));
  const [stop, setStop] = useState<Set<string>>(
    () => new Set(target?.kind === 'registration' ? target.linked.filter((f) => f.stopByDefault).map((f) => f.obligationId) : []),
  );
  if (!target) return null;
  const linked = target.kind === 'registration' ? target.linked : [];
  // Services and post-incorporation steps switch off whole; only filings run by the month.
  const needsMonth = target.kind === 'registration' || target.kind === 'compliance';
  return (
    <Modal
      open
      onOpenChange={(open) => (open ? undefined : onClose())}
      eyebrow={
        target.kind === 'registration' ? 'Registration' : target.kind === 'service' ? 'Service' : target.kind === 'step' ? 'Post-incorporation step' : 'Compliance'
      }
      title={`Turn off ${target.name}?`}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button
            variant="strong"
            disabled={saving || (needsMonth && !/^\d{4}-\d{2}$/.test(month))}
            onClick={() => onConfirm({ note: note.trim(), from: `${month}-01`, stopFilings: [...stop] })}
          >
            {saving ? 'Saving…' : 'Turn off'}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 text-[13px]">
        <p className="text-ink-muted">
          {target.kind === 'service'
            ? 'This client leaves that module: its pickers, lists and reminders. Work already saved stays and comes back when you turn it on again.'
            : target.kind === 'step'
              ? 'The step leaves this client\'s steps, timeline and counts, and the next step opens without it. Work already saved stays and comes back when you turn it on again.'
              : 'It leaves this client\'s lists and counts from the month you pick. Earlier months stay as they are, and filed periods are kept.'}
        </p>
        {target.kind === 'step' && target.saved ? (
          <p className="text-[12.5px] text-warn">This step already has saved work.</p>
        ) : null}
        {target.kind === 'step' && target.warning ? <p className="text-[12.5px] text-warn">{target.warning}</p> : null}
        <div className="grid gap-1.5">
          <label htmlFor="scope-off-reason" className="font-medium text-ink">Reason</label>
          <Textarea id="scope-off-reason" value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={500} placeholder="For example: not an MSME" />
        </div>
        {needsMonth ? (
          <div className="grid gap-1.5">
            <label htmlFor="scope-off-from" className="font-medium text-ink">Off from</label>
            <Input id="scope-off-from" type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="w-48" />
          </div>
        ) : null}
        {linked.length ? (
          <fieldset className="grid gap-2">
            <legend className="mb-1 font-medium text-ink">Filings this registration starts</legend>
            <p className="text-[12.5px] text-ink-muted">Ticked filings stop too. Untick any the client still owes.</p>
            {linked.map((f) => (
              <label key={f.obligationId} className="flex items-start gap-2">
                <Checkbox
                  checked={stop.has(f.obligationId)}
                  onCheckedChange={(v) =>
                    setStop((prev) => {
                      const next = new Set(prev);
                      if (v === true) next.add(f.obligationId);
                      else next.delete(f.obligationId);
                      return next;
                    })
                  }
                  className="mt-0.5"
                />
                <span className="grid">
                  <span className="text-ink">{f.name}</span>
                  {f.caution ? <span className="text-[12px] text-warn">{f.caution}</span> : null}
                </span>
              </label>
            ))}
          </fieldset>
        ) : null}
      </div>
    </Modal>
  );
}

function OffLine({ from, note, by }: { from: string | null; note: string | null; by?: string | null }) {
  const parts = [from ? `Off from ${monthLabel(from)}` : 'Off', note, by ? `by ${by}` : null].filter(Boolean);
  return <span className="line-clamp-2 text-[12px] text-ink-muted">{parts.join(' · ')}</span>;
}

/**
 * One small card per item, in the look of the Registrations tab boxes (owner request 14 Dec 2026:
 * "keep the cards small like we did in registrations, keep it simple"): the name and a short line
 * on the left, the switch top right, and the chip (if any) along the bottom. An item that is off
 * goes quiet so the ones that apply stand out.
 */
function ScopeCard({ name, on, lines, chip, toggle }: {
  name: string;
  on: boolean;
  lines: ReactNode;
  chip?: ReactNode;
  toggle: ReactNode;
}) {
  return (
    <li
      className={cn(
        'flex min-h-[92px] flex-col gap-2 rounded-2xl border-1.5 p-4 transition-colors',
        on ? 'border-line bg-surface-raised' : 'border-line-soft bg-surface-sunken',
      )}
    >
      <div className="flex items-start gap-3">
        <div className="grid min-w-0 flex-1 gap-0.5">
          <b className={cn('text-[14px] font-medium leading-snug', on ? 'text-ink' : 'text-ink-muted')}>{name}</b>
          {lines}
        </div>
        <span className="flex-none pt-0.5">{toggle}</span>
      </div>
      {chip ? <div className="mt-auto flex flex-wrap gap-1.5">{chip}</div> : null}
    </li>
  );
}

function CardGrid({ children, empty }: { children: ReactNode; empty?: string | null }) {
  if (empty) return <p className="rounded-2xl border-1.5 border-line bg-surface-raised px-5 py-6 text-center text-[13px] text-ink-muted">{empty}</p>;
  return <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">{children}</ul>;
}

function RegistrationCard({ row, canEdit, busy, onToggle }: { row: ScopeItemRow; canEdit: boolean; busy: boolean; onToggle: (on: boolean) => void }) {
  const look = row.suggestion ? SUGGESTION_LOOK[row.suggestion.suggest] : null;
  const disagrees = row.suggestion && row.suggestion.suggest !== 'check' && (row.suggestion.suggest === 'on') !== row.on;
  return (
    <ScopeCard
      name={row.name}
      on={row.on}
      lines={!row.on ? <OffLine from={row.offFrom} note={row.note} by={row.updatedByName} /> : null}
      chip={
        look ? (
          <Chip tone={disagrees ? 'warn' : look.tone} title={row.suggestion?.reason}>
            {look.word}
          </Chip>
        ) : null
      }
      toggle={<Switch size="sm" checked={row.on} disabled={!canEdit || busy} onCheckedChange={onToggle} aria-label={`${row.name} applies`} />}
    />
  );
}

function ComplianceCard({ row, canEdit, busy, onToggle }: { row: ObligationProfileViewRow; canEdit: boolean; busy: boolean; onToggle: (on: boolean) => void }) {
  const on = row.mode === 'exclude' ? false : row.effectiveOn || row.mode === 'include';
  const replaced = !on && row.supersededBy.length > 0;
  const chip = replaced ? (
    <Chip tone="idle">Replaced by a newer filing</Chip>
  ) : row.mode === 'exclude' ? null : !row.mode && !row.defaultOn ? (
    <Chip tone="idle">{row.optIn ? 'Opt-in' : 'Not suggested'}</Chip>
  ) : null;
  return (
    <ScopeCard
      name={row.particular}
      on={on}
      lines={
        <>
          {row.frequency ? <span className="text-[12px] text-ink-muted">{row.frequency}</span> : null}
          {row.mode === 'exclude' ? <OffLine from={row.offFrom} note={row.note} /> : null}
        </>
      }
      chip={chip}
      toggle={<Switch size="sm" checked={on} disabled={!canEdit || busy || replaced} onCheckedChange={onToggle} aria-label={`${row.particular} applies`} />}
    />
  );
}

/** Receivables sheets name a client in free text and are not linked to a client record yet. */
const SERVICE_NOTE: Record<string, string> = {
  'svc-receivables': 'Receivables sheets are not linked to a client record yet, so this switch only records the choice.',
};

function ServiceCard({ row, canEdit, busy, onToggle }: { row: ScopeItemRow; canEdit: boolean; busy: boolean; onToggle: (on: boolean) => void }) {
  const extra = SERVICE_NOTE[row.id];
  return (
    <ScopeCard
      name={row.name}
      on={row.on}
      lines={
        <>
          {row.detail ? <span className="line-clamp-2 text-[12px] text-ink-muted">{row.detail}</span> : null}
          {extra ? <span className="text-[12px] text-warn">{extra}</span> : null}
          {!row.on ? <OffLine from={null} note={row.note} by={row.updatedByName} /> : null}
        </>
      }
      toggle={<Switch size="sm" checked={row.on} disabled={!canEdit || busy} onCheckedChange={onToggle} aria-label={`${row.name} applies`} />}
    />
  );
}

/** One post-incorporation step: its number and forms, the suggestion chip, and its switch. */
function PostStepCard({ row, canEdit, busy, onToggle }: { row: ScopeItemRow; canEdit: boolean; busy: boolean; onToggle: (on: boolean) => void }) {
  const look = row.suggestion ? SUGGESTION_LOOK[row.suggestion.suggest] : null;
  const disagrees = row.suggestion && row.suggestion.suggest !== 'check' && (row.suggestion.suggest === 'on') !== row.on;
  return (
    <ScopeCard
      name={row.name}
      on={row.on}
      lines={
        <>
          {row.detail ? <span className="line-clamp-2 text-[12px] text-ink-muted">{row.detail}</span> : null}
          {!row.on ? <OffLine from={null} note={row.note} by={row.updatedByName} /> : null}
        </>
      }
      chip={
        look ? (
          <Chip tone={disagrees ? 'warn' : look.tone} title={row.suggestion?.reason}>
            {look.word}
          </Chip>
        ) : null
      }
      toggle={<Switch size="sm" checked={row.on} disabled={!canEdit || busy} onCheckedChange={onToggle} aria-label={`${row.name} applies`} />}
    />
  );
}

/** Copies another client's registration, post-incorporation step and service switches onto this one. */
function CopyScope({ engagementId, busy, onCopy }: { engagementId: string; busy: boolean; onCopy: (fromId: string, name: string) => void }) {
  const { engagements } = useApp();
  const [from, setFrom] = useState('');
  const options = useMemo(
    () =>
      engagements
        .filter((e) => e.id !== engagementId)
        .map((e) => ({ value: e.id, label: e.companyName }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [engagements, engagementId],
  );
  if (!options.length) return null;
  const picked = options.find((o) => o.value === from);
  return (
    <div className="flex flex-wrap items-center gap-2 text-[13px]">
      <span className="text-ink-muted">Copy registrations, post-incorporation steps and services from</span>
      <FilterSelect
        aria-label="Client to copy from"
        value={from}
        onChange={(e) => setFrom(e.target.value)}
        options={[{ value: '', label: 'Pick a client' }, ...options]}
      />
      <Button size="sm" variant="outline" disabled={!picked || busy} onClick={() => picked && onCopy(picked.value, picked.label)}>
        {busy ? 'Copying…' : 'Copy'}
      </Button>
    </div>
  );
}

function RequestChange({ busy, onSend }: { busy: boolean; onSend: (text: string) => Promise<boolean> }) {
  const [text, setText] = useState('');
  return (
    <div className="grid gap-2">
      <p className="text-[13px] text-ink-muted">Managers and admins change the scope. Tell them what should change and they get a notice.</p>
      <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} maxLength={500} placeholder="For example: WebPT has no MSME registration" />
      <div>
        <Button size="sm" disabled={busy || text.trim().length < 3} onClick={async () => (await onSend(text.trim())) && setText('')}>
          {busy ? 'Sending…' : 'Request change'}
        </Button>
      </div>
    </div>
  );
}

type ScopeSubTab = 'registrations' | 'postSteps' | 'compliances' | 'services' | 'questionnaire' | 'history';

/** A step has saved work once anyone has moved it off "not started". */
const UNTOUCHED = new Set(['', 'not-started', 'not-applicable']);

/** Compliance cards come in groups by area (GST, Income tax, Labour …) so a long list stays easy to scan. */
function groupByArea(rows: ObligationProfileViewRow[]): { area: string; rows: ObligationProfileViewRow[] }[] {
  const map = new Map<string, ObligationProfileViewRow[]>();
  for (const r of rows) {
    const area = r.complianceArea?.trim() || 'Other';
    const list = map.get(area);
    if (list) list.push(r);
    else map.set(area, [r]);
  }
  return [...map.entries()].map(([area, list]) => ({ area, rows: list }));
}

export function RecordScope({ engagement }: { engagement: Engagement }) {
  const { scope, isLoading, error, put } = useClientScope(engagement.id);
  const { getStateForEngagement } = useApp();
  const [offTarget, setOffTarget] = useState<OffTarget | null>(null);
  const [filter, setFilter] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const params = useSearchParams();
  // A link to one question (`?q=`) or an old `?tab=questionnaire` link opens the Questionnaire sub-tab.
  const [sub, setSub] = useState<ScopeSubTab>(() =>
    params.get('q') || params.get('tab') === 'questionnaire' ? 'questionnaire' : 'registrations',
  );

  const compliances = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const rows = scope?.compliances ?? [];
    return q ? rows.filter((r) => `${r.particular} ${r.complianceArea}`.toLowerCase().includes(q)) : rows;
  }, [scope?.compliances, filter]);
  const complianceGroups = useMemo(() => groupByArea(compliances), [compliances]);

  const save = async (id: string, body: Record<string, unknown>, done: string) => {
    setBusyId(id);
    try {
      await put.mutateAsync(body);
      toastSuccess(done);
      return true;
    } catch (err) {
      toastError('Could not save the change', errorMessage(err));
      return false;
    } finally {
      setBusyId(null);
    }
  };

  const regTotal = scope?.registrations.length ?? 0;
  const regOff = scope?.registrations.filter((r) => !r.on).length ?? 0;
  const compTotal = scope?.compliances.length ?? 0;
  const compOff = scope?.compliances.filter((r) => r.mode === 'exclude').length ?? 0;
  const stepTotal = scope?.postSteps.length ?? 0;
  const stepOff = scope?.postSteps.filter((r) => !r.on).length ?? 0;
  const svcTotal = scope?.services.length ?? 0;
  const svcOff = scope?.services.filter((r) => !r.on).length ?? 0;
  const canEdit = Boolean(scope?.canEdit);
  const onOf = (total: number, off: number) => (total ? `${total - off}/${total}` : undefined);

  return (
    <div className="grid gap-4">
      {isLoading ? <p className="text-[13px] text-ink-muted">Loading the scope…</p> : null}
      {!isLoading && !scope ? <p className="text-[13px] text-ink-muted">{error ? errorMessage(error) : 'The scope is not available.'}</p> : null}
      {scope?.canRequest ? (
        <DashSection title="Ask for a change">
          <RequestChange
            busy={put.isPending}
            onSend={async (text) => {
              try {
                await put.mutateAsync({ action: 'request', text });
                toastSuccess('Request sent', 'The managers on this client got a notice.');
                return true;
              } catch (err) {
                toastError('Could not send the request', errorMessage(err));
                return false;
              }
            }}
          />
        </DashSection>
      ) : null}

      {scope && canEdit ? (
        <CopyScope
          engagementId={engagement.id}
          busy={busyId === 'copy'}
          onCopy={(fromId, name) =>
            void save('copy', { action: 'copy', fromEngagementId: fromId }, `Copied the registrations, post-incorporation steps and services of ${name}`)
          }
        />
      ) : null}

      <SpectrumTabs
        variant="underline"
        label="Scope sections"
        items={[
          ...(scope
            ? [
                { key: 'registrations', label: 'Registrations', count: onOf(regTotal, regOff) },
                { key: 'postSteps', label: 'Post-incorporation', count: onOf(stepTotal, stepOff) },
                { key: 'compliances', label: 'Compliances', count: onOf(compTotal, compOff) },
                { key: 'services', label: 'Services', count: onOf(svcTotal, svcOff) },
              ]
            : []),
          { key: 'questionnaire', label: 'Questionnaire' },
          ...(scope?.history.length ? [{ key: 'history', label: 'History', count: scope.history.length }] : []),
        ]}
        value={scope || sub === 'questionnaire' ? sub : 'questionnaire'}
        onChange={(k) => setSub(k as ScopeSubTab)}
      />

      {scope && sub === 'registrations' ? (
        <div className="grid gap-3">
          <p className="text-[12.5px] text-ink-muted">
            {regOff ? `${regOff} turned off. ` : 'All on. '}The chip shows what the questionnaire suggests. Check means it cannot tell.
          </p>
          <CardGrid empty={regTotal ? null : 'No registrations to switch.'}>
            {scope.registrations.map((row) => (
              <RegistrationCard
                key={row.id}
                row={row}
                canEdit={canEdit}
                busy={busyId === row.id}
                onToggle={(on) =>
                  on
                    ? void save(row.id, { action: 'set', kind: 'registration', items: [{ id: row.id, on: true }] }, `${row.name} is on`)
                    : setOffTarget({ kind: 'registration', id: row.id, name: row.name, linked: row.linked })
                }
              />
            ))}
          </CardGrid>
        </div>
      ) : null}

      {scope && sub === 'postSteps' ? (
        <div className="grid gap-3">
          <p className="text-[12.5px] text-ink-muted">
            {stepOff ? `${stepOff} turned off. ` : 'All on. '}A step that is off leaves this client's steps and timeline. The chip shows what the client's details suggest.
          </p>
          <CardGrid empty={stepTotal ? null : 'No post-incorporation steps to switch.'}>
            {scope.postSteps.map((row) => (
              <PostStepCard
                key={row.id}
                row={row}
                canEdit={canEdit}
                busy={busyId === row.id}
                onToggle={(on) => {
                  if (on) {
                    void save(row.id, { action: 'set', kind: 'step', items: [{ id: row.id, on: true }] }, `${row.name} is on`);
                    return;
                  }
                  const status = String(getStateForEngagement(engagement)?.[row.id]?.status ?? '');
                  setOffTarget({ kind: 'step', id: row.id, name: row.name, warning: row.warning ?? null, saved: !UNTOUCHED.has(status) });
                }}
              />
            ))}
          </CardGrid>
        </div>
      ) : null}

      {scope && sub === 'compliances' ? (
        <div className="grid gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <Input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Search compliances" aria-label="Search compliances" className="max-w-xs" />
            <span className="text-[12.5px] text-ink-muted">{compOff ? `${compOff} turned off` : 'As the questionnaire decides'}</span>
          </div>
          {complianceGroups.length ? (
            complianceGroups.map((g) => (
              <section key={g.area} className="grid gap-2">
                <h3 className="text-[12.5px] font-semibold uppercase tracking-wide text-ink-muted">{`${g.area} · ${g.rows.length}`}</h3>
                <CardGrid>
                  {g.rows.map((row) => (
                    <ComplianceCard
                      key={row.obligationId}
                      row={row}
                      canEdit={canEdit}
                      busy={busyId === row.obligationId}
                      onToggle={(on) =>
                        on
                          ? void save(row.obligationId, { action: 'compliance', obligationId: row.obligationId, on: true }, `${row.particular} is on`)
                          : setOffTarget({ kind: 'compliance', id: row.obligationId, name: row.particular })
                      }
                    />
                  ))}
                </CardGrid>
              </section>
            ))
          ) : (
            <CardGrid empty={filter.trim() ? 'No compliance matches the search.' : 'No compliances to switch.'}>{null}</CardGrid>
          )}
        </div>
      ) : null}

      {scope && sub === 'services' ? (
        <div className="grid gap-3">
          <p className="text-[12.5px] text-ink-muted">
            {svcOff ? `${svcOff} turned off. ` : 'All on. '}A service that is off hides this client from that module.
          </p>
          <CardGrid empty={svcTotal ? null : 'No services to switch.'}>
            {scope.services.map((row) => (
              <ServiceCard
                key={row.id}
                row={row}
                canEdit={canEdit}
                busy={busyId === row.id}
                onToggle={(on) =>
                  on
                    ? void save(row.id, { action: 'set', kind: 'service', items: [{ id: row.id, on: true }] }, `${row.name} is on`)
                    : setOffTarget({ kind: 'service', id: row.id, name: row.name })
                }
              />
            ))}
          </CardGrid>
        </div>
      ) : null}

      {sub === 'questionnaire' || !scope ? <RecordQuestionnaire engagement={engagement} /> : null}

      {scope && sub === 'history' ? (
        <DashSection title="History" meta={`${scope.history.length} changes`}>
          <ul className="grid gap-1.5 text-[12.5px]">
            {scope.history.map((h) => (
              <li key={h.id} className="flex gap-2">
                <span className="w-32 flex-none text-ink-muted">{whenLabel(h.at)}</span>
                <span className="min-w-0 text-ink">
                  {h.summary}
                  {h.actorName ? <span className="text-ink-muted">{` · ${h.actorName}`}</span> : null}
                </span>
              </li>
            ))}
          </ul>
        </DashSection>
      ) : null}

      <TurnOffModal
        key={offTarget ? `${offTarget.kind}:${offTarget.id}` : 'none'}
        target={offTarget}
        saving={put.isPending}
        onClose={() => setOffTarget(null)}
        onConfirm={async ({ note, from, stopFilings }) => {
          if (!offTarget) return;
          const ok =
            offTarget.kind === 'service' || offTarget.kind === 'step'
              ? await save(offTarget.id, { action: 'set', kind: offTarget.kind, items: [{ id: offTarget.id, on: false, note: note || null }] }, `${offTarget.name} is off`)
              : offTarget.kind === 'registration'
              ? await save(
                  offTarget.id,
                  { action: 'set', kind: 'registration', items: [{ id: offTarget.id, on: false, note: note || null, from }], stopFilings },
                  `${offTarget.name} is off`,
                )
              : await save(offTarget.id, { action: 'compliance', obligationId: offTarget.id, on: false, note: note || null, from }, `${offTarget.name} is off`);
          if (ok) setOffTarget(null);
        }}
      />
    </div>
  );
}
