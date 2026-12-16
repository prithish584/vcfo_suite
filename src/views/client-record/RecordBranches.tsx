'use client';

import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { Chip } from '@/components/ui/spectrum-chip';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { FilterSelect } from '@/components/ui/native-select';
import { DashSection } from '@/components/dash/DashSection';
import { cn } from '@/lib/utils';
import type { Engagement } from '@/data/engagements';
import type { BranchesPage, BranchView } from '@/db/repositories/branches';
import { apiFetch } from '@/lib/projects/engagements-db';
import { errorMessage, toastError, toastSuccess } from '@/lib/toast-errors';
import { stateName, stateRule, stateRules } from '@/data/state-rules';
import {
  BRANCH_FILING_LABEL,
  BRANCH_KINDS,
  REGISTRATION_LABEL,
  REGISTRATION_STATUSES,
  branchSuggestions,
  gstModeFor,
  gstinProblem,
  type BranchLike,
  type RegistrationItem,
  type ScopeLine,
  type ScopeUnit,
} from '@/lib/branches';

/**
 * BRANCHES TAB of the client record (Dec 2026, "branches by Farhath"). A company adds its branches,
 * each in a state. Filings that change by state (GST, professional tax, labour welfare fund) run once
 * for every extra state; labour registers and the holiday list run for every branch. The head office
 * and its state use the company's own filings, so they get no copy. The rules are in
 * `docs/context/notes/branches.md`.
 *
 * - Branches are grouped by state, each with its filing status (overdue, due soon, on track).
 * - Admins and managers add, change, close, reopen and remove branches, and switch each state's or
 *   branch's filings on or off (Scope) and record its registrations. A project lead sends a request.
 * - Adding a branch shows what changes: a new GSTIN for a new state, or an additional place of
 *   business in a state the company already has, and the registrations the branch may need.
 */

const apiPath = (engagementId: string) => `/api/engagements/${encodeURIComponent(engagementId)}/branches`;

function useBranches(engagementId: string) {
  const queryClient = useQueryClient();
  const key = ['client-branches', engagementId] as const;
  const query = useQuery({
    queryKey: key,
    queryFn: () => apiFetch<BranchesPage>(apiPath(engagementId), { fallbackError: 'Could not load the branches.' }),
    staleTime: 10_000,
  });
  const put = useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      apiFetch<BranchesPage & { ok?: boolean; notified?: number }>(apiPath(engagementId), {
        method: 'PUT',
        body: JSON.stringify(body),
        fallbackError: 'Could not save the change.',
      }),
    onSuccess: (data) => {
      if (data && 'branches' in data) queryClient.setQueryData(key, data);
      else void queryClient.invalidateQueries({ queryKey: key });
      // A change moves filings, so the client's filing lists load again.
      void queryClient.invalidateQueries({ queryKey: ['engagement-obligations', engagementId] });
      void queryClient.invalidateQueries({ queryKey: ['client-filings'] });
    },
  });
  return { page: query.data ?? null, isLoading: query.isLoading, error: query.error, put };
}

/** One colour per state, so a state reads the same in every list. */
const STATE_TILE = ['bg-data-1', 'bg-data-2', 'bg-data-3', 'bg-data-4', 'bg-data-5', 'bg-data-6'];

const HEALTH_WORD: Record<BranchView['rollup']['health'], string> = {
  overdue: 'Overdue',
  due_soon: 'Due soon',
  on_track: 'On track',
  none: 'No filings',
};

const STATUS_WORD: Record<string, string> = { held: 'Held', applied: 'Applied', needed: 'Needed', not_needed: 'Not needed' };

const STATE_ITEMS: RegistrationItem[] = ['gst', 'pt', 'lwf'];
const BRANCH_ITEMS: RegistrationItem[] = ['se', 'trade', 'posh', 'clra', 'labour_registers'];

function dateLabel(iso: string | null | undefined): string {
  if (!iso) return '';
  return new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

function kindLabel(kind: string): string {
  return kind.charAt(0).toUpperCase() + kind.slice(1);
}

/* ------------------------------------------------------------------ the form */

interface BranchForm {
  name: string;
  kind: string;
  stateCode: string;
  city: string;
  address: string;
  openedOn: string;
  staffCount: string;
  contractStaffCount: string;
  gstin: string;
  isHeadOffice: boolean;
  notes: string;
}

const EMPTY_FORM: BranchForm = {
  name: '',
  kind: 'office',
  stateCode: '',
  city: '',
  address: '',
  openedOn: '',
  staffCount: '',
  contractStaffCount: '',
  gstin: '',
  isHeadOffice: false,
  notes: '',
};

function formOf(b: BranchView): BranchForm {
  return {
    name: b.name,
    kind: b.kind,
    stateCode: b.stateCode,
    city: b.city ?? '',
    address: b.address ?? '',
    openedOn: b.openedOn ?? '',
    staffCount: b.staffCount == null ? '' : String(b.staffCount),
    contractStaffCount: b.contractStaffCount == null ? '' : String(b.contractStaffCount),
    gstin: b.gstin ?? '',
    isHeadOffice: b.isHeadOffice,
    notes: b.notes ?? '',
  };
}

const num = (s: string) => (s.trim() === '' ? null : Math.max(0, Math.floor(Number(s))));

function bodyOf(f: BranchForm) {
  return {
    name: f.name.trim(),
    kind: f.kind,
    stateCode: f.stateCode,
    city: f.city.trim() || null,
    address: f.address.trim() || null,
    openedOn: f.openedOn || null,
    staffCount: num(f.staffCount),
    contractStaffCount: num(f.contractStaffCount),
    gstin: f.gstin.trim().toUpperCase() || null,
    isHeadOffice: f.isHeadOffice,
    notes: f.notes.trim() || null,
  };
}

function BranchModal({
  editing,
  branches,
  saving,
  onClose,
  onSave,
}: {
  editing: BranchView | 'new';
  branches: BranchView[];
  saving: boolean;
  onClose: () => void;
  onSave: (form: BranchForm) => void;
}) {
  const isNew = editing === 'new';
  const [f, setF] = useState<BranchForm>(() =>
    isNew ? { ...EMPTY_FORM, isHeadOffice: !branches.some((b) => b.isHeadOffice && !b.closedOn) } : formOf(editing),
  );
  const set = <K extends keyof BranchForm>(k: K, v: BranchForm[K]) => setF((prev) => ({ ...prev, [k]: v }));
  const states = useMemo(() => stateRules().map((r) => ({ value: r.code, label: r.name })), []);
  const draft: BranchLike = {
    id: isNew ? 'new' : editing.id,
    name: f.name,
    kind: f.kind,
    stateCode: f.stateCode,
    staffCount: num(f.staffCount),
    contractStaffCount: num(f.contractStaffCount),
    isHeadOffice: f.isHeadOffice,
    closedOn: isNew ? null : editing.closedOn,
  };
  const others = branches.filter((b) => b.id !== draft.id);
  const home = others.find((b) => b.isHeadOffice && !b.closedOn);
  const rule = stateRule(f.stateCode);
  const gstMode = f.stateCode ? gstModeFor(others, f.stateCode) : null;
  const sameAsHome = Boolean(home && home.stateCode === f.stateCode);
  const suggestions = f.stateCode ? branchSuggestions(draft, others) : [];
  const gstinError = f.stateCode ? gstinProblem(f.gstin, f.stateCode) : null;
  const ready = f.name.trim().length > 0 && Boolean(f.stateCode) && !gstinError;

  return (
    <Modal
      open
      size="lg"
      onOpenChange={(open) => (open ? undefined : onClose())}
      eyebrow="Branch"
      title={isNew ? 'Add a branch' : `Change ${editing.name}`}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button variant="strong" disabled={saving || !ready} onClick={() => onSave(f)}>
            {saving ? 'Saving…' : isNew ? 'Add branch' : 'Save'}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 text-[13px]">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <label htmlFor="branch-name" className="font-medium text-ink">Name</label>
            <Input id="branch-name" value={f.name} onChange={(e) => set('name', e.target.value)} maxLength={120} placeholder="For example: Pune office" />
          </div>
          <div className="grid gap-1.5">
            <label htmlFor="branch-kind" className="font-medium text-ink">Kind</label>
            <FilterSelect id="branch-kind" size="md" value={f.kind} onChange={(e) => set('kind', e.target.value)} options={BRANCH_KINDS.map((k) => ({ value: k, label: kindLabel(k) }))} />
          </div>
          <div className="grid gap-1.5">
            <label htmlFor="branch-state" className="font-medium text-ink">State</label>
            <FilterSelect id="branch-state" size="md" value={f.stateCode} onChange={(e) => set('stateCode', e.target.value)} options={[{ value: '', label: 'Pick a state' }, ...states]} />
          </div>
          <div className="grid gap-1.5">
            <label htmlFor="branch-city" className="font-medium text-ink">City</label>
            <Input id="branch-city" value={f.city} onChange={(e) => set('city', e.target.value)} maxLength={120} />
          </div>
          <div className="grid gap-1.5 sm:col-span-2">
            <label htmlFor="branch-address" className="font-medium text-ink">Address</label>
            <Input id="branch-address" value={f.address} onChange={(e) => set('address', e.target.value)} maxLength={300} />
          </div>
          <div className="grid gap-1.5">
            <label htmlFor="branch-opened" className="font-medium text-ink">Opened on</label>
            <Input id="branch-opened" type="date" value={f.openedOn} onChange={(e) => set('openedOn', e.target.value)} className="w-48" />
          </div>
          <div className="grid gap-1.5">
            <label htmlFor="branch-gstin" className="font-medium text-ink">GSTIN</label>
            <Input id="branch-gstin" value={f.gstin} onChange={(e) => set('gstin', e.target.value.toUpperCase())} maxLength={15} placeholder="Leave empty until it is issued" className="font-mono" />
            {gstinError ? <span className="text-[12px] text-danger">{gstinError}</span> : null}
          </div>
          <div className="grid gap-1.5">
            <label htmlFor="branch-staff" className="font-medium text-ink">Staff</label>
            <Input id="branch-staff" type="number" min={0} value={f.staffCount} onChange={(e) => set('staffCount', e.target.value)} className="w-32" />
          </div>
          <div className="grid gap-1.5">
            <label htmlFor="branch-contract" className="font-medium text-ink">Contract staff</label>
            <Input id="branch-contract" type="number" min={0} value={f.contractStaffCount} onChange={(e) => set('contractStaffCount', e.target.value)} className="w-32" />
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Checkbox id="branch-head-office" checked={f.isHeadOffice} onCheckedChange={(v) => set('isHeadOffice', v === true)} />
          <label htmlFor="branch-head-office" className="text-ink">This is the head office (registered office)</label>
        </div>
        <div className="grid gap-1.5">
            <label htmlFor="branch-notes" className="font-medium text-ink">Notes</label>
          <Textarea id="branch-notes" value={f.notes} onChange={(e) => set('notes', e.target.value)} rows={2} maxLength={2000} />
        </div>

        {f.stateCode ? (
          <div className="grid gap-2 rounded-md border border-line bg-identity-soft/40 p-3">
            <p className="font-medium text-ink">What this changes</p>
            {f.isHeadOffice ? (
              <p className="text-ink-2">The head office uses the company&apos;s own registrations and filings. No extra state filings start.</p>
            ) : sameAsHome ? (
              <p className="text-ink-2">
                {rule?.name ?? f.stateCode} is the head office&apos;s state, so its GST, professional tax and labour welfare fund stay with the company. Add it to the GST registration as an additional place of business.
              </p>
            ) : gstMode === 'new_gstin' ? (
              <p className="text-ink-2">
                {rule?.name ?? f.stateCode} is a new state. It needs its own GSTIN, and its own GSTR-1, GSTR-3B and annual returns start
                {rule?.pt ? ', with a professional tax return' : ''}
                {rule?.lwf ? ' and the labour welfare fund' : ''}.
              </p>
            ) : (
              <p className="text-ink-2">The company already has a branch in {rule?.name ?? f.stateCode}. Add it to that state&apos;s GSTIN as an additional place of business. The state&apos;s filings already run.</p>
            )}
            {suggestions.length ? (
              <ul className="grid gap-1">
                {suggestions.map((s) => (
                  <li key={s.item} className="flex items-start gap-2">
                    <Chip tone={s.level === 'state' ? 'violet' : 'teal'} dot={false}>{s.title}</Chip>
                    <span className="text-[12.5px] text-ink-muted">{s.reason}</span>
                  </li>
                ))}
              </ul>
            ) : null}
            {rule?.checkBeforeGoLive ? <p className="text-[12px] text-ink-muted">State rules last checked {dateLabel(rule.lastChecked)}.</p> : null}
          </div>
        ) : null}
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ confirm and close */

type Pending =
  | { kind: 'close'; branch: BranchView }
  | { kind: 'remove'; branch: BranchView };

function ConfirmModal({ pending, saving, onClose, onConfirm }: {
  pending: Pending;
  saving: boolean;
  onClose: () => void;
  onConfirm: (closedOn?: string) => void;
}) {
  const [closedOn, setClosedOn] = useState(() => new Date().toISOString().slice(0, 10));
  const { branch } = pending;
  const isClose = pending.kind === 'close';
  return (
    <Modal
      open
      onOpenChange={(open) => (open ? undefined : onClose())}
      eyebrow="Branch"
      title={isClose ? `Close ${branch.name}?` : `Remove ${branch.name}?`}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button variant={isClose ? 'strong' : 'destructive'} disabled={saving || (isClose && !closedOn)} onClick={() => onConfirm(isClose ? closedOn : undefined)}>
            {saving ? 'Saving…' : isClose ? 'Close branch' : 'Remove'}
          </Button>
        </>
      }
    >
      <div className="grid gap-3 text-[13px]">
        {isClose ? (
          <>
            <p className="text-ink-muted">Its filings stop after the day it closes. Filed periods stay. When the last branch in a state closes, that state&apos;s filings stop too.</p>
            <div className="grid gap-1.5">
            <label htmlFor="branch-closed" className="font-medium text-ink">Closed on</label>
              <Input id="branch-closed" type="date" value={closedOn} onChange={(e) => setClosedOn(e.target.value)} className="w-48" />
            </div>
          </>
        ) : (
          <p className="text-ink-muted">Use this for a branch added by mistake. A branch with filed periods cannot be removed; close it instead.</p>
        )}
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ the list */

function FilingBar({ b }: { b: BranchView }) {
  const r = b.rollup;
  if (!r.total) return <span className="text-[12.5px] text-ink-muted">Company filings</span>;
  const pct = (n: number) => `${Math.round((n / r.total) * 100)}%`;
  return (
    <span className="grid gap-1">
      <span className="flex h-2 w-28 overflow-hidden rounded-full bg-line">
        <span className="bg-positive-mid" style={{ width: pct(r.filed) }} />
        <span className="bg-warning-mid" style={{ width: pct(r.dueSoon) }} />
        <span className="bg-danger-mid" style={{ width: pct(r.overdue) }} />
      </span>
      <span className="text-[12px] text-ink-muted">{r.filed} of {r.total} filed</span>
    </span>
  );
}

function BranchRow({ b, canEdit, busy, onEdit, onClose, onReopen, onHeadOffice, onRemove }: {
  b: BranchView;
  canEdit: boolean;
  busy: boolean;
  onEdit: () => void;
  onClose: () => void;
  onReopen: () => void;
  onHeadOffice: () => void;
  onRemove: () => void;
}) {
  const closed = Boolean(b.closedOn);
  return (
    <tr className={cn('border-t border-line align-top', closed && 'opacity-60')}>
      <td className="py-2.5 pr-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-medium text-ink">{b.name}</span>
          {b.isHeadOffice ? <Chip tone="prog" dot={false}>Head office</Chip> : null}
          {b.suggestions.some((s) => s.item === 'posh') ? <Chip tone="violet" dot={false}>POSH</Chip> : null}
          {b.suggestions.some((s) => s.item === 'clra') ? <Chip tone="violet" dot={false}>CLRA</Chip> : null}
        </div>
        <div className="text-[12px] text-ink-muted">
          {[kindLabel(b.kind), b.city, b.openedOn ? `opened ${dateLabel(b.openedOn)}` : null, closed ? `closed ${dateLabel(b.closedOn)}` : null].filter(Boolean).join(' · ')}
        </div>
      </td>
      <td className="py-2.5 pr-3">
        {b.gstin ? <span className="font-mono text-[12.5px] text-ink">{b.gstin}</span> : null}
        <div className="text-[12px] text-ink-muted">
          {b.gstMode === 'head_office' ? 'Company GSTIN' : b.gstMode === 'new_gstin' ? 'Own GSTIN' : 'Additional place'}
        </div>
      </td>
      <td className="py-2.5 pr-3 text-ink">
        {b.staffCount ?? '–'}
        {b.contractStaffCount ? <span className="text-[12px] text-ink-muted"> + {b.contractStaffCount} contract</span> : null}
      </td>
      <td className="py-2.5 pr-3"><FilingBar b={b} /></td>
      <td className="py-2.5 pr-3">
        {closed ? <Chip tone="idle">Closed</Chip> : <Chip>{HEALTH_WORD[b.rollup.health]}</Chip>}
        {b.rollup.overdue ? <div className="text-[12px] text-danger">{b.rollup.overdue} overdue</div> : null}
      </td>
      <td className="py-2.5 pr-3 text-[12.5px]">
        {b.rollup.next ? (
          <>
            <div className="text-ink">{b.rollup.next.filing}</div>
            <div className="text-ink-muted">{dateLabel(b.rollup.next.dueDate)}</div>
          </>
        ) : (
          <span className="text-ink-muted">–</span>
        )}
      </td>
      {canEdit ? (
        <td className="py-2.5 text-right">
          <div className="flex flex-wrap justify-end gap-1">
            <Button size="sm" variant="quiet" disabled={busy} onClick={onEdit}>Edit</Button>
            {closed ? (
              <Button size="sm" variant="quiet" disabled={busy} onClick={onReopen}>Reopen</Button>
            ) : (
              <>
                {!b.isHeadOffice ? <Button size="sm" variant="quiet" disabled={busy} onClick={onHeadOffice}>Make head office</Button> : null}
                {!b.isHeadOffice ? <Button size="sm" variant="quiet" disabled={busy} onClick={onClose}>Close</Button> : null}
              </>
            )}
            {!b.isHeadOffice ? <Button size="sm" variant="quiet" disabled={busy} onClick={onRemove}>Remove</Button> : null}
          </div>
        </td>
      ) : null}
    </tr>
  );
}

/* ------------------------------------------------------------------ scope and registrations */

function ScopeUnitCard({ unit, canEdit, busy, registrations, onScope, onRegistration }: {
  unit: ScopeUnit;
  canEdit: boolean;
  busy: boolean;
  registrations: BranchesPage['registrations'];
  onScope: (line: ScopeLine, on: boolean) => void;
  onRegistration: (item: RegistrationItem, status: string) => void;
}) {
  const items = unit.kind === 'state' ? STATE_ITEMS : BRANCH_ITEMS;
  const statusOf = (item: string) => registrations.find((r) => r.scopeKey === unit.key && r.item === item)?.status ?? '';
  return (
    <div className="grid gap-3 rounded-md border border-line bg-surface-raised p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-ink">{unit.label}</span>
        <Chip tone={unit.kind === 'state' ? 'violet' : 'teal'} dot={false}>{unit.kind === 'state' ? 'State' : 'Branch'}</Chip>
        {unit.startOn ? <span className="text-[12px] text-ink-muted">from {dateLabel(unit.startOn)}</span> : null}
        {unit.closedOn ? <Chip tone="idle">Closed {dateLabel(unit.closedOn)}</Chip> : null}
      </div>
      {unit.lines.length ? (
        <ul className="grid gap-2">
          {unit.lines.map((line) => (
            <li key={line.obligationId} className="flex items-start justify-between gap-3">
              <span className="grid">
                <span className="text-[13px] text-ink">
                  {BRANCH_FILING_LABEL[line.obligationId] ?? line.obligationId}
                  {line.source === 'scope' ? <span className="ml-1.5 text-[12px] text-identity">changed</span> : null}
                </span>
                <span className="text-[12px] text-ink-muted">{line.reason}</span>
              </span>
              <Switch
                size="sm"
                checked={line.on}
                disabled={!canEdit || busy}
                onCheckedChange={(v) => onScope(line, v === true)}
                aria-label={`${BRANCH_FILING_LABEL[line.obligationId] ?? line.obligationId} for ${unit.label}`}
              />
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-[12.5px] text-ink-muted">No filings of its own.</p>
      )}
      <div className="grid gap-1.5 border-t border-line pt-2">
        <span className="text-[12px] font-medium text-ink-2">Registrations</span>
        <div className="grid gap-1.5 sm:grid-cols-2">
          {items.map((item) => (
            <div key={item} className="flex items-center justify-between gap-2 text-[12.5px]">
              <label htmlFor={`reg-${unit.key}-${item}`} className="text-ink">{REGISTRATION_LABEL[item]}</label>
              <FilterSelect
                id={`reg-${unit.key}-${item}`}
                value={statusOf(item)}
                disabled={!canEdit || busy}
                onChange={(e) => e.target.value && onRegistration(item, e.target.value)}
                options={[{ value: '', label: 'Not set' }, ...REGISTRATION_STATUSES.map((s) => ({ value: s, label: STATUS_WORD[s] }))]}
                aria-label={`${REGISTRATION_LABEL[item]} for ${unit.label}`}
              />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function RequestChange({ busy, onSend }: { busy: boolean; onSend: (text: string) => Promise<boolean> }) {
  const [text, setText] = useState('');
  return (
    <div className="grid gap-2 text-[13px]">
      <p className="text-ink-muted">Admins and managers change branches. Tell them what to add, close or switch.</p>
      <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={2} maxLength={500} placeholder="For example: the Pune office opened on 1 December" />
      <div>
        <Button size="sm" disabled={busy || text.trim().length < 3} onClick={async () => (await onSend(text.trim())) && setText('')}>
          Send request
        </Button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ the tab */

export function RecordBranches({ engagement }: { engagement: Engagement }) {
  const { page, isLoading, error, put } = useBranches(engagement.id);
  const [editing, setEditing] = useState<BranchView | 'new' | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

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

  const branches = useMemo(() => page?.branches ?? [], [page?.branches]);
  const groups = useMemo(() => {
    const map = new Map<string, BranchView[]>();
    for (const b of branches) map.set(b.stateCode, [...(map.get(b.stateCode) ?? []), b]);
    // The head office's state first, then the others by name.
    return [...map.entries()]
      .map(([code, list]) => ({ code, list: list.sort((a, b) => Number(b.isHeadOffice) - Number(a.isHeadOffice) || a.name.localeCompare(b.name)) }))
      .sort((a, b) => Number(b.code === page?.homeState) - Number(a.code === page?.homeState) || stateName(a.code).localeCompare(stateName(b.code)));
  }, [branches, page?.homeState]);

  const open = branches.filter((b) => !b.closedOn);
  const stats = [
    { label: 'Branches', value: open.length, note: branches.length > open.length ? `${branches.length - open.length} closed` : undefined },
    { label: 'States', value: new Set(open.map((b) => b.stateCode)).size },
    { label: 'Overdue', value: open.reduce((n, b) => n + b.rollup.overdue, 0), hot: true },
    { label: 'Due in 30 days', value: open.reduce((n, b) => n + b.rollup.dueSoon, 0) },
    { label: 'Filed', value: open.reduce((n, b) => n + b.rollup.filed, 0), good: true },
  ];
  const canEdit = Boolean(page?.canEdit);
  const busy = put.isPending;

  return (
    <div className="grid gap-4">
      {isLoading ? <p className="text-[13px] text-ink-muted">Loading the branches…</p> : null}
      {!isLoading && !page ? <p className="text-[13px] text-ink-muted">{error ? errorMessage(error) : 'The branches are not available.'}</p> : null}

      {page ? (
        <DashSection
          title="Branches"
          meta={`${open.length} open in ${new Set(open.map((b) => b.stateCode)).size} states`}
          right={canEdit ? <Button size="sm" onClick={() => setEditing('new')}>Add branch</Button> : null}
        >
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {stats.map((s) => (
              <div key={s.label} className="rounded-md border border-line bg-surface-raised px-3 py-2">
                <div className="text-[12px] text-ink-muted">{s.label}</div>
                <div className={cn('text-[22px] font-semibold', s.hot && Number(s.value) > 0 ? 'text-danger' : s.good ? 'text-positive' : 'text-ink')}>{s.value}</div>
                {s.note ? <div className="text-[12px] text-ink-muted">{s.note}</div> : null}
              </div>
            ))}
          </div>
          {!branches.length ? (
            <p className="mt-3 text-[13px] text-ink-muted">
              No branches yet. Add the head office first, then each branch. A branch in a new state starts that state&apos;s GST, professional tax and labour welfare fund filings.
            </p>
          ) : null}
          {branches.length && !page.homeState ? (
            <p className="mt-3 text-[13px] text-warning">Mark one open branch as the head office. Until then no branch filings are made.</p>
          ) : null}
        </DashSection>
      ) : null}

      {page?.canEdit === false ? (
        <DashSection title="Ask for a change">
          <RequestChange
            busy={busy}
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

      {groups.map((g, i) => {
        const rule = stateRule(g.code);
        return (
          <DashSection
            key={g.code}
            title={rule?.name ?? g.code}
            titleLead={<span className={cn('inline-block h-3 w-3 rounded-sm', STATE_TILE[i % STATE_TILE.length])} aria-hidden />}
            meta={[
              g.code === page?.homeState ? 'Head office state' : 'Extra state',
              rule?.pt ? 'PT' : null,
              rule?.lwf ? 'LWF' : null,
              `${g.list.length} ${g.list.length === 1 ? 'branch' : 'branches'}`,
            ].filter(Boolean).join(' · ')}
          >
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[13px]">
                <thead>
                  <tr className="text-[12px] text-ink-muted">
                    <th className="pb-1.5 pr-3 font-medium">Branch</th>
                    <th className="pb-1.5 pr-3 font-medium">GSTIN</th>
                    <th className="pb-1.5 pr-3 font-medium">Staff</th>
                    <th className="pb-1.5 pr-3 font-medium">Filings</th>
                    <th className="pb-1.5 pr-3 font-medium">Status</th>
                    <th className="pb-1.5 pr-3 font-medium">Next due</th>
                    {canEdit ? <th className="pb-1.5" /> : null}
                  </tr>
                </thead>
                <tbody>
                  {g.list.map((b) => (
                    <BranchRow
                      key={b.id}
                      b={b}
                      canEdit={canEdit}
                      busy={busy}
                      onEdit={() => setEditing(b)}
                      onClose={() => setPending({ kind: 'close', branch: b })}
                      onRemove={() => setPending({ kind: 'remove', branch: b })}
                      onReopen={() => void save(b.id, { action: 'update', branchId: b.id, patch: { closedOn: null } }, `Reopened ${b.name}`)}
                      onHeadOffice={() => void save(b.id, { action: 'update', branchId: b.id, patch: { isHeadOffice: true } }, `${b.name} is now the head office`)}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          </DashSection>
        );
      })}

      {page?.scope.length ? (
        <DashSection title="Scope by state and branch" meta="Switch a filing off where it does not apply">
          <div className="grid gap-3 lg:grid-cols-2">
            {page.scope.map((unit) => (
              <ScopeUnitCard
                key={unit.key}
                unit={unit}
                canEdit={canEdit}
                busy={busyId === unit.key}
                registrations={page.registrations}
                onScope={(line, on) =>
                  void save(
                    unit.key,
                    { action: 'scope', scopeKey: unit.key, obligationId: line.obligationId, mode: on === line.defaultOn ? null : on ? 'include' : 'exclude' },
                    `${BRANCH_FILING_LABEL[line.obligationId] ?? line.obligationId} ${on ? 'on' : 'off'} for ${unit.label}`,
                  )
                }
                onRegistration={(item, status) =>
                  void save(unit.key, { action: 'registration', scopeKey: unit.key, item, status }, `${REGISTRATION_LABEL[item]}: ${STATUS_WORD[status]} for ${unit.label}`)
                }
              />
            ))}
          </div>
        </DashSection>
      ) : null}

      {editing && page ? (
        <BranchModal
          editing={editing}
          branches={branches}
          saving={busy}
          onClose={() => setEditing(null)}
          onSave={async (form) => {
            const body = bodyOf(form);
            const ok =
              editing === 'new'
                ? await save('new', { action: 'create', branch: body }, `Added ${body.name}`)
                : await save(editing.id, { action: 'update', branchId: editing.id, patch: body }, `Saved ${body.name}`);
            if (ok) setEditing(null);
          }}
        />
      ) : null}

      {pending ? (
        <ConfirmModal
          pending={pending}
          saving={busy}
          onClose={() => setPending(null)}
          onConfirm={async (closedOn) => {
            const b = pending.branch;
            const ok =
              pending.kind === 'close'
                ? await save(b.id, { action: 'update', branchId: b.id, patch: { closedOn } }, `Closed ${b.name}`)
                : await save(b.id, { action: 'delete', branchId: b.id }, `Removed ${b.name}`);
            if (ok) setPending(null);
          }}
        />
      ) : null}
    </div>
  );
}
