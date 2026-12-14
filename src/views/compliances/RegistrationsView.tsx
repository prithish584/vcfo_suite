'use client';

import { RegistrationDocumentsButton } from '@/components/documents/record-documents';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useMemo, useRef } from 'react';
import { PageTransition } from '@/components/shell/PageTransition';
import { SEO } from '@/components/SEO';
import { FilterSelect } from '@/components/ui/native-select';
import { EFilingGrid, type EFilingColumn } from '@/components/dash/EFilingGrid';
import { Button } from '@/components/ui/button';
import { StatusBox, type StatusBoxState } from '@/components/ui/status-box';
import { SpectrumTabs } from '@/components/ui/spectrum-tabs';
import { OwnerChip, type Owner } from '@/components/ui/spectrum-chip';
import { useApp } from '@/context/AppContext';
import type { Engagement } from '@/data/engagements';
import { REG_SHORT } from '@/lib/client-portal/credentials';
import { cn } from '@/lib/utils';
import { ALL_COMPANIES, normaliseCompanyParam, recordItemHref, soleCompany, type ComplianceScope } from '@/views/compliances/compliance-scope';
import { isIdentifier } from '@/lib/compliance/spectrum-status';
import { statusBoxOfWord } from '@/lib/compliance/status-box-state';
import { StatusCell } from '@/views/compliances/spectrum-parts';
import { useViewParams } from '@/views/compliances/view-params';
import { useRegistrationFacts, type RegistrationFacts } from '@/hooks/use-registration-facts';
import { renewalOf } from '@/lib/registrations/registration-facts';
import { RegistrationBoxes } from '@/views/compliances/RegistrationBoxes';
import { GroupedGrid, HeadCard, KeyHint, useListKeys, type GridColumn, type GridGroup } from '@/views/compliances/grouped-grid';
import {
  regDateLabel,
  registrationRows,
  registrationsTurnedOff,
  workbookRowKey,
  type RegistrationRow,
  type RegWord,
} from '@/views/compliances/registration-rows';

/** Who acts next: the tabs over the list (owner redesign, 13 December 2026). */
type RegFilter = '' | 'client' | 'sbc' | 'authority' | 'done' | 'renewals';
const REG_FILTERS: RegFilter[] = ['client', 'sbc', 'authority', 'done', 'renewals'];
/** Older links used the number strip's keys; "waiting" still opens "Waiting on client". */
function filterOf(param: string): RegFilter {
  if (param === 'waiting') return 'client';
  return (REG_FILTERS as string[]).includes(param) ? (param as RegFilter) : '';
}
/** Renewals tab: a stored expiry within this many days, or past. */
const RENEWAL_WINDOW_DAYS = 60;
/** The list order: what needs action first. */
const WORD_RANK: Record<RegWord, number> = {
  Overdue: 0,
  Waiting: 1,
  'Due soon': 2,
  'In progress': 3,
  'Not started': 4,
  Done: 5,
  'Not needed': 6,
};
const OWNER_LABEL: Record<Owner, string> = { client: 'Client', sbc: 'SBC', mca: 'Authority', manager: 'Manager' };

/** P26: the one status sign (grey not due, amber due soon, red overdue, green tick done); the legend under the grid. */
const SIGN_LEGEND: Array<{ state: StatusBoxState; label: string }> = [
  { state: 'todo', label: 'Not due yet' },
  { state: 'soon', label: 'Due soon' },
  { state: 'overdue', label: 'Overdue' },
  { state: 'done', label: 'Done' },
];

/** The sign for a registration: the status box, or a faint dash when it is not needed. */
function RegSign({ row, now }: { row: RegistrationRow; now: Date }) {
  if (row.word === 'Not needed') {
    return (
      <span role="img" aria-label="Not needed" title="Not needed" className="inline-block w-3.5 text-center text-ink-faint">
        –
      </span>
    );
  }
  return <StatusBox state={statusBoxOfWord(row.word, row.dueDate, now)} label={row.word} />;
}

/** P27: the view (boxes, list, grid) and the state tile come back on a bare visit. */
const REGISTRATIONS_MEMORY = { key: 'registrations:params', params: ['view', 'state'] } as const;

/**
 * REGISTRATIONS — the registration-phase steps across the staff member's engagements.
 * Underline tabs say who acts next (All, Waiting on client, With SBC, With authority, Done,
 * Renewals); the list is one table sorted by what needs action first, with "Not needed" last.
 * The number strip and the side cards are gone (owner redesign, 13 December 2026). The grid
 * view still shows each client against each registration, and boxes stay for one client.
 *
 * The roster in `scope` is the caller's own (scoped by `AuthContext`) and the step state is
 * `getStateForEngagement`; pre-incorporation companies are left out. `?company=`, `?view=` and
 * `?state=` carry the state on refresh; the old `?state=waiting` opens "Waiting on client".
 *
 * Numbers and renewal dates come from the slim, scoped `GET /api/registrations` read (G-05,
 * G-06). `embedded` renders the list as a tab of the client record (G-19): the state stays in
 * memory, boxes are the default and the page head is left to the record.
 */
export function RegistrationsView({
  shellBase,
  scope,
  embedded = false,
  pagePath,
}: {
  shellBase: string;
  scope: ComplianceScope;
  embedded?: boolean;
  /** The page this list lives on when it is not `${shellBase}/registrations` (super admin practice page). */
  pagePath?: string;
}) {
  const now = useMemo(() => new Date(), []);
  const { user, getStateForEngagement } = useApp();
  // A project lead lists only the registrations that are theirs or shared (`leadOwns`).
  const role = user?.role;
  const myInternId = user?.internId;
  const myUserId = user?.id;
  const lead = useMemo(() => (role === 'intern' ? { internId: myInternId, userId: myUserId } : null), [role, myInternId, myUserId]);
  const basePath = pagePath ?? `${shellBase}/registrations`;
  // Super admin has no record pages of its own; it opens the admin ones, as its journey links do.
  const recordBase = `${shellBase === '/app/super' ? '/app/admin' : shellBase}/registrations`;
  const params = useViewParams(basePath, embedded, REGISTRATIONS_MEMORY);
  const factsQ = useRegistrationFacts({ engagementId: embedded ? scope.engagements[0]?.id : null });
  const factOf = (r: RegistrationRow): RegistrationFacts | undefined => factsQ.data?.[r.engagement.id]?.[r.item.id];
  const numberOf = (r: RegistrationRow): string | undefined => factOf(r)?.number ?? r.number;

  const engagements = useMemo(
    () => scope.engagements.filter((e) => !scope.preIncorporationIds.has(e.id)),
    [scope.engagements, scope.preIncorporationIds],
  );
  // Locked to one client (inside its record): no picker, no client column, links stay in the record.
  const locked = scope.lockedClient ?? null;
  const pathname = usePathname();
  const sole = locked ? (engagements.find((e) => e.id === locked.id) ?? null) : soleCompany(engagements);
  const companyId = locked ? locked.id : sole ? sole.id : normaliseCompanyParam(params.get('company'), engagements);
  // The firm-wide page opens on the list, sorted by what needs action (owner, 13 December 2026);
  // a client's record keeps the boxes. `?view=` keeps the other views.
  const defaultView = embedded ? 'boxes' : 'list';
  const viewParam = params.get('view');
  const view: 'boxes' | 'list' | 'grid' = viewParam === 'grid' || viewParam === 'list' || viewParam === 'boxes' ? viewParam : defaultView;
  // Every staff shell has labour registers; super admin opens the admin ones.
  const labourRegistersBase =
    shellBase === '/app/admin' || shellBase === '/app/lead' || shellBase === '/app/manager'
      ? `${shellBase}/labour-registers`
      : shellBase === '/app/super'
        ? '/app/admin/labour-registers'
        : null;
  // Inside a client's record the page opens with that client chosen and its picker hidden.
  const labourRegistersHref = labourRegistersBase && locked ? `${labourRegistersBase}?client=${encodeURIComponent(locked.id)}` : labourRegistersBase;
  const filter = filterOf(params.get('state') ?? '');

  const inView: Engagement[] = useMemo(
    () => (companyId === ALL_COMPANIES ? engagements : engagements.filter((e) => e.id === companyId)),
    [engagements, companyId],
  );
  const items = useMemo(() => registrationRows(inView, getStateForEngagement, now, lead), [inView, getStateForEngagement, now, lead]);
  // On a client's own record the boxes show even while the company is incorporating, so its
  // portal logins can be kept from day one; the firm-wide page still leaves those companies out.
  const boxEngagements = embedded ? scope.engagements : null;
  const boxItems = useMemo(
    () => (boxEngagements ? registrationRows(boxEngagements, getStateForEngagement, now, lead) : null),
    [boxEngagements, getStateForEngagement, now, lead],
  );
  const turnedOff = registrationsTurnedOff(inView);
  const live = items.filter((r) => r.word !== 'Not needed');
  const notNeeded = items.filter((r) => r.word === 'Not needed');
  // A renewal is a granted registration whose stored expiry falls within 60 days or has passed.
  const renewalSoon = (r: RegistrationRow) => {
    const renewal = renewalOf(factOf(r), now);
    return Boolean(renewal && renewal.days <= RENEWAL_WINDOW_DAYS);
  };
  const match = (r: RegistrationRow, f: RegFilter): boolean => {
    switch (f) {
      case '':
        return true;
      case 'client':
        return r.owner === 'client';
      case 'sbc':
        return r.owner === 'sbc' || r.owner === 'manager';
      case 'authority':
        return r.owner === 'mca';
      case 'done':
        return r.word === 'Done';
      case 'renewals':
        return renewalSoon(r);
    }
  };
  const byAction = (a: RegistrationRow, b: RegistrationRow) =>
    WORD_RANK[a.word] - WORD_RANK[b.word] || (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999') || a.name.localeCompare(b.name);
  const shown = live.filter((r) => match(r, filter)).sort(byAction);
  const count = (f: RegFilter) => live.filter((r) => match(r, f)).length;

  const setParams = params.set;
  const hrefOf = (r: RegistrationRow) => (locked ? recordItemHref(pathname, 'registrations', r.key) : `${recordBase}/${encodeURIComponent(r.key)}`);

  // Who acts next. The tabs replace the number strip and the five side cards.
  const whoTabs = (
    <SpectrumTabs
      variant="underline"
      label="Who acts next"
      items={[
        { key: '', label: 'All', count: live.length },
        { key: 'client', label: 'Waiting on client', count: count('client') },
        { key: 'sbc', label: 'With SBC', count: count('sbc') },
        { key: 'authority', label: 'With authority', count: count('authority') },
        { key: 'done', label: 'Done', count: count('done') },
        { key: 'renewals', label: 'Renewals', count: count('renewals') },
      ]}
      value={filter}
      onChange={(k) => setParams({ state: k || null })}
    />
  );

  const groups: GridGroup<RegistrationRow>[] = [
    { id: 'open', label: 'To do', rows: shown.filter((r) => r.word !== 'Done') },
    { id: 'done', label: 'Done', rows: shown.filter((r) => r.word === 'Done') },
  ];
  // "Not needed" closes the list on the All tab.
  if (!filter && notNeeded.length) groups.push({ id: 'na', label: 'Not needed', rows: notNeeded });

  const listCols: GridColumn<RegistrationRow>[] = [
    {
      key: 'name',
      label: 'Registration',
      render: (r) => {
        const number = numberOf(r);
        return (
          <span className="block min-w-0">
            <b className="block truncate text-[14px] font-medium text-ink">{r.name}</b>
            <span className={cn('block truncate text-[12.5px] text-ink-muted', number && isIdentifier(number) && 'font-mono')}>
              {number ?? r.form ?? r.authority}
            </span>
          </span>
        );
      },
    },
    ...(locked
      ? []
      : [
          {
            key: 'client',
            label: 'Client',
            width: 180,
            className: 'hidden md:table-cell',
            render: (r: RegistrationRow) => <span className="block truncate text-ink-2">{r.engagement.companyName}</span>,
          } satisfies GridColumn<RegistrationRow>,
        ]),
    {
      key: 'docs',
      label: 'Documents',
      width: 120,
      render: (r) => <RegistrationDocumentsButton stepId={r.item.id} engagementId={r.engagement.id} title={locked ? r.name : `${r.name} · ${r.engagement.companyName}`} />,
    },
    {
      key: 'next',
      label: 'Next step',
      width: 124,
      className: 'hidden sm:table-cell',
      render: (r) => (r.owner ? <OwnerChip owner={r.owner} label={OWNER_LABEL[r.owner]} /> : <span className="text-ink-faint">—</span>),
    },
    {
      key: 'date',
      label: 'Due',
      width: 120,
      render: (r) => {
        const d = regDateLabel(r, now);
        return <span className={cn('whitespace-nowrap', d.className ?? 'text-ink-muted')}>{d.text}</span>;
      },
    },
    {
      key: 'status',
      label: 'Status',
      width: 128,
      render: (r) => (r.word === 'Not needed' ? <RegSign row={r} now={now} /> : <StatusCell word={r.word} dueIso={r.dueDate} now={now} />),
    },
  ];

  // Grid view: one row per client, one column per registration.
  const types = useMemo(() => (items.length ? [...new Map(items.map((r) => [r.item.id, r.item])).values()] : []), [items]);
  const byKey = new Map(items.map((r) => [r.key, r]));
  const gridCols: EFilingColumn<Engagement>[] = [
    ...(locked ? [] : [{ key: 'client', header: 'Client', width: '200px', render: (e: Engagement) => <b className="font-medium text-ink">{e.companyName}</b> } satisfies EFilingColumn<Engagement>]),
    ...types.map(
      (item): EFilingColumn<Engagement> => ({
        key: item.id,
        header: <span title={item.title}>{REG_SHORT[workbookRowKey(item) ?? ''] ?? item.title.split(' ')[0]}</span>,
        width: '64px',
        align: 'center',
        render: (e) => {
          const r = byKey.get(`${e.id}~${item.id}`);
          if (!r) return null;
          return (
            <Link href={hrefOf(r)} className="grid h-6 place-items-center hover:opacity-80" aria-label={`${e.companyName} · ${item.title} · ${r.word}`} title={`${item.title} · ${r.word}`}>
              <RegSign row={r} now={now} />
            </Link>
          );
        },
      }),
    ),
  ];

  // List keys (prototype `useListKeys`); inside the client record the ref stays unattached.
  const listRef = useRef<HTMLDivElement>(null);
  const filterRef = useRef<HTMLSpanElement>(null);
  useListKeys(listRef, filterRef);

  const head = (
    <span ref={filterRef} className="contents">
      {locked || sole ? null : (
        <FilterSelect
          aria-label="Client"
          options={[{ value: ALL_COMPANIES, label: 'All my clients' }, ...engagements.map((e) => ({ value: e.id, label: e.companyName }))]}
          value={companyId}
          onChange={(e) => setParams({ company: e.target.value === ALL_COMPANIES ? null : e.target.value })}
        />
      )}
      <SpectrumTabs
        label="View"
        items={[
          { key: 'list', label: 'List' },
          { key: 'boxes', label: 'Boxes' },
          { key: 'grid', label: 'Grid' },
        ]}
        value={view}
        onChange={(v) => setParams({ view: v === defaultView ? null : v })}
      />
      {filter || (!locked && !sole && companyId !== ALL_COMPANIES) ? (
        <Button size="sm" variant="ghost" onClick={() => setParams({ state: null, company: null })}>
          Clear
        </Button>
      ) : null}
    </span>
  );
  const title = embedded ? '' : 'Registrations';

  return (
    <PageTransition>
      {embedded ? null : <SEO title="Registrations — VCFO Suite" description="Statutory registrations across your clients." path={basePath} />}
      <div className="reg-soft grid grid-cols-[minmax(0,1fr)] gap-4">
        {embedded ? null : <h1 className="sr-only">Registrations</h1>}
        {turnedOff ? (
          <p className="text-[12.5px] text-ink-muted">
            {turnedOff === 1 ? '1 registration is' : `${turnedOff} registrations are`} turned off on the client&apos;s Scope tab and not listed.
          </p>
        ) : null}
        <div ref={embedded ? undefined : listRef} className="min-w-0">
          {view === 'boxes' ? (
            <HeadCard title={title} count={shown.length} right={head}>
              <div className="px-4 pt-2">{whoTabs}</div>
              <div className="p-4">
                <RegistrationBoxes
                  rows={boxItems ? boxItems.filter((r) => r.word === 'Not needed' ? !filter : match(r, filter)) : filter ? shown : [...shown, ...notNeeded]}
                  hrefOf={hrefOf}
                  labourRegistersHref={labourRegistersHref}
                  hoverClients={!embedded}
                  lockedClientId={locked?.id}
                />
              </div>
            </HeadCard>
          ) : view === 'grid' ? (
            <HeadCard title={title} count={inView.length} right={head}>
              <EFilingGrid
                caption={locked ? 'Registrations' : 'Registrations by client'}
                columns={gridCols}
                rows={inView}
                rowKey={(e) => e.id}
                pageSize={10}
                minWidth={(locked ? 0 : 200) + types.length * 64}
                empty="No clients"
              />
              <div className="hidden flex-wrap items-center gap-3 border-t border-line-soft px-4 py-2 text-[12.5px] text-ink-muted md:flex">
                {SIGN_LEGEND.map((l) => (
                  <span key={l.state} className="inline-flex items-center gap-1.5">
                    <StatusBox state={l.state} label={l.label} />
                    {l.label}
                  </span>
                ))}
                <span className="inline-flex items-center gap-1.5">
                  <span aria-hidden className="inline-block w-3.5 text-center text-ink-faint">
                    –
                  </span>
                  Not needed
                </span>
              </div>
            </HeadCard>
          ) : (
            <GroupedGrid
              title={title}
              count={shown.length}
              right={head}
              bar={whoTabs}
              columns={listCols}
              groups={groups}
              rowKey={(r) => r.key}
              rowHref={hrefOf}
              empty={filter === 'client' ? 'Nothing waiting on a client' : filter === 'renewals' ? 'No renewals in 60 days' : 'No registrations in view'}
              footer={
                <>
                  <span>Sorted by what needs action first</span>
                  {companyId === ALL_COMPANIES && !locked ? <span>{inView.length} clients</span> : null}
                  {embedded ? null : <KeyHint />}
                </>
              }
            />
          )}
        </div>
      </div>
    </PageTransition>
  );
}
