'use client';

import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { Chip, type ChipTone } from '@/components/ui/spectrum-chip';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { DashSection } from '@/components/dash/DashSection';
import { FilterSelect } from '@/components/ui/native-select';
import { useApp } from '@/context/AppContext';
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
  | { kind: 'service'; id: string; name: string };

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
  return (
    <Modal
      open
      onOpenChange={(open) => (open ? undefined : onClose())}
      eyebrow={target.kind === 'registration' ? 'Registration' : target.kind === 'service' ? 'Service' : 'Compliance'}
      title={`Turn off ${target.name}?`}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button
            variant="strong"
            disabled={saving || (target.kind !== 'service' && !/^\d{4}-\d{2}$/.test(month))}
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
            : 'It leaves this client\'s lists and counts from the month you pick. Earlier months stay as they are, and filed periods are kept.'}
        </p>
        <div className="grid gap-1.5">
          <label htmlFor="scope-off-reason" className="font-medium text-ink">Reason</label>
          <Textarea id="scope-off-reason" value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={500} placeholder="For example: not an MSME" />
        </div>
        {target.kind !== 'service' ? (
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
  return <span className="text-[12px] text-ink-muted">{parts.join(' · ')}</span>;
}

function RegistrationRow({ row, canEdit, busy, onToggle }: { row: ScopeItemRow; canEdit: boolean; busy: boolean; onToggle: (on: boolean) => void }) {
  const look = row.suggestion ? SUGGESTION_LOOK[row.suggestion.suggest] : null;
  const disagrees = row.suggestion && row.suggestion.suggest !== 'check' && (row.suggestion.suggest === 'on') !== row.on;
  return (
    <li className="flex items-center gap-3 border-b border-line-soft px-1 py-2.5 last:border-b-0">
      <div className="grid min-w-0 flex-1 gap-0.5">
        <span className={row.on ? 'text-[13.5px] text-ink' : 'text-[13.5px] text-ink-muted line-through decoration-line-strong'}>{row.name}</span>
        {!row.on ? <OffLine from={row.offFrom} note={row.note} by={row.updatedByName} /> : null}
      </div>
      {look ? (
        <Chip tone={disagrees ? 'warn' : look.tone} title={row.suggestion?.reason} className="hidden sm:inline-flex">
          {look.word}
        </Chip>
      ) : null}
      <Switch size="sm" checked={row.on} disabled={!canEdit || busy} onCheckedChange={onToggle} aria-label={`${row.name} applies`} />
    </li>
  );
}

function ComplianceRow({ row, canEdit, busy, onToggle }: { row: ObligationProfileViewRow; canEdit: boolean; busy: boolean; onToggle: (on: boolean) => void }) {
  const on = row.mode === 'exclude' ? false : row.effectiveOn || row.mode === 'include';
  const replaced = !on && row.supersededBy.length > 0;
  return (
    <li className="flex items-center gap-3 border-b border-line-soft px-1 py-2.5 last:border-b-0">
      <div className="grid min-w-0 flex-1 gap-0.5">
        <span className={on ? 'text-[13.5px] text-ink' : 'text-[13.5px] text-ink-muted'}>{row.particular}</span>
        <span className="text-[12px] text-ink-muted">
          {[row.complianceArea, row.frequency].filter(Boolean).join(' · ')}
          {row.mode === 'exclude' ? ` · ${row.offFrom ? `Off from ${monthLabel(row.offFrom)}` : 'Off'}${row.note ? ` · ${row.note}` : ''}` : ''}
          {replaced ? ' · Replaced by a newer filing' : ''}
          {!row.mode && !row.defaultOn && !replaced ? ` · ${row.optIn ? 'Opt-in' : 'Not suggested by the questionnaire'}` : ''}
        </span>
      </div>
      <Switch size="sm" checked={on} disabled={!canEdit || busy || replaced} onCheckedChange={onToggle} aria-label={`${row.particular} applies`} />
    </li>
  );
}

/** Receivables sheets name a client in free text and are not linked to a client record yet. */
const SERVICE_NOTE: Record<string, string> = {
  'svc-receivables': 'Receivables sheets are not linked to a client record yet, so this switch only records the choice.',
};

function ServiceRow({ row, canEdit, busy, onToggle }: { row: ScopeItemRow; canEdit: boolean; busy: boolean; onToggle: (on: boolean) => void }) {
  const extra = SERVICE_NOTE[row.id];
  return (
    <li className="flex items-center gap-3 border-b border-line-soft px-1 py-2.5 last:border-b-0">
      <div className="grid min-w-0 flex-1 gap-0.5">
        <span className={row.on ? 'text-[13.5px] text-ink' : 'text-[13.5px] text-ink-muted line-through decoration-line-strong'}>{row.name}</span>
        {row.detail ? <span className="text-[12px] text-ink-muted">{row.detail}</span> : null}
        {extra ? <span className="text-[12px] text-warn">{extra}</span> : null}
        {!row.on ? <OffLine from={null} note={row.note} by={row.updatedByName} /> : null}
      </div>
      <Switch size="sm" checked={row.on} disabled={!canEdit || busy} onCheckedChange={onToggle} aria-label={`${row.name} applies`} />
    </li>
  );
}

/** Copies another client's registration and service switches onto this one. */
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
      <span className="text-ink-muted">Copy registrations and services from</span>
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

export function RecordScope({ engagement }: { engagement: Engagement }) {
  const { scope, isLoading, error, put } = useClientScope(engagement.id);
  const [offTarget, setOffTarget] = useState<OffTarget | null>(null);
  const [filter, setFilter] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const compliances = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const rows = scope?.compliances ?? [];
    return q ? rows.filter((r) => `${r.particular} ${r.complianceArea}`.toLowerCase().includes(q)) : rows;
  }, [scope?.compliances, filter]);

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

  const regOff = scope?.registrations.filter((r) => !r.on).length ?? 0;
  const compOff = scope?.compliances.filter((r) => r.mode === 'exclude').length ?? 0;
  const svcOff = scope?.services.filter((r) => !r.on).length ?? 0;
  const canEdit = Boolean(scope?.canEdit);

  return (
    <div className="grid gap-4">
      {isLoading ? <p className="text-[13px] text-ink-muted">Loading the scope…</p> : null}
      {!isLoading && !scope ? <p className="text-[13px] text-ink-muted">{error ? errorMessage(error) : 'The scope is not available.'}</p> : null}
      {scope ? (
        <>
          {scope.canRequest ? (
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

          {canEdit ? (
            <CopyScope
              engagementId={engagement.id}
              busy={busyId === 'copy'}
              onCopy={(fromId, name) =>
                void save('copy', { action: 'copy', fromEngagementId: fromId }, `Copied the registrations and services of ${name}`)
              }
            />
          ) : null}

          <DashSection title="Registrations" meta={regOff ? `${regOff} turned off` : 'All on'}>
            <p className="mb-1 text-[12.5px] text-ink-muted">The chip shows what the questionnaire suggests. Check means it cannot tell.</p>
            <ul className="grid">
              {scope.registrations.map((row) => (
                <RegistrationRow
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
            </ul>
          </DashSection>

          <DashSection title="Compliances" meta={compOff ? `${compOff} turned off` : 'As the questionnaire decides'}>
            <Input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Search compliances" className="mb-2 max-w-xs" />
            <ul className="grid">
              {compliances.map((row) => (
                <ComplianceRow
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
            </ul>
          </DashSection>
        </>
      ) : null}

      {scope ? (
        <DashSection title="Services" meta={svcOff ? `${svcOff} turned off` : 'All on'}>
          <p className="mb-1 text-[12.5px] text-ink-muted">A service that is off hides this client from that module.</p>
          <ul className="grid">
            {scope.services.map((row) => (
              <ServiceRow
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
          </ul>
        </DashSection>
      ) : null}

      <RecordQuestionnaire engagement={engagement} />

      {scope?.history.length ? (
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
            offTarget.kind === 'service'
              ? await save(offTarget.id, { action: 'set', kind: 'service', items: [{ id: offTarget.id, on: false, note: note || null }] }, `${offTarget.name} is off`)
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
