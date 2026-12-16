'use client';

/**
 * Compliances · Filings (VCFO Spectrum FilingsScreen): "Filings by month" and "Progress by act"
 * for the financial year the Date Range ends in (every column and bar drills down), then the T1
 * grid with every filter in its head bar (R-08): the Date Range menu with its arrows (owner,
 * 14 Dec 2026, Zoho's report filter: This Month by default, financial quarters and years), the
 * frequency switch with counts, the Act and Status filter chips, Export (Excel, PDF or CSV, of the
 * same range) and the calendar link.
 * A row opens the side panel at the right edge (F-10); that row keeps a soft blurple fill.
 * The row has no portal ↗ arrow: a client opens the filing here, not on the government portal.
 *
 * URL state: ?range=<preset> or ?range=custom&from=&to= · ?cadence=all|monthly|quarterly|annual
 * · ?area= · ?status= all|over|due|up|ok · ?filing=<id> · ?cat=statutory|non-statutory (All when
 * absent). Older links with ?fy=, ?period=YYYY-MM or ?view=year open the closest range.
 *
 * F-1 to F-3 (COMPLIANCE-MODEL.md 4.5): the All · Statutory · Non-statutory switch in the head
 * bar. Non-statutory rows are the completed tasks SBC shared with the client
 * (GET /api/compliances/tasks), with their deliverable file; a row opens the task page. The
 * counts, "Filings by month" and "Progress by act" (a "Tasks" bar) follow the switch. An act
 * pick hides the tasks, which have no regulator; Export stays the statutory register.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQueries, useQuery } from '@tanstack/react-query';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { CalendarDays, Download } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { FilingsExportMenu } from '@/components/compliances/FilingsExportMenu';
import { PdfPreviewModal, type PreviewFile } from '@/components/compliances/PdfPreviewModal';
import { SpectrumTabs } from '@/components/ui/spectrum-tabs';
import { Term } from '@/components/ui/term';
import { SkeletonRows } from '@/components/ui/empty-state';
import { EFilingGrid, type EFilingColumn } from '@/components/dash/EFilingGrid';
import { AssistChip } from '@/components/compliances/AssistParts';
import { useAssistRuns } from '@/components/compliances/use-compliance-records';
import { latestBySubject } from '@/lib/assist-runs/runs';
import { usePortal } from '../../PortalProvider';
import { portalHref } from '../../routes';
import {
  AREAS,
  AREA_LABEL,
  AREA_ORDER,
  filterArea,
  fyLabelOf,
  fyStartOfMonth,
  sortByDue,
  statusOf,
  todayIso,
  type AreaCode,
  type AreaFilter,
  type CompStatus,
  type PortalFiling,
} from '@/lib/client-portal/compliances';
import { compFilingsQueryOptions, fetchProofs, proofHref, useCompFilings, useDownload, useEngagementParam } from './api';
import { DateRangeMenu } from '@/components/compliances/DateRangeMenu';
import {
  DEFAULT_DATE_RANGE_KEY,
  dateRangeParams,
  fyBounds,
  fyStartOfIso,
  fyStartsInRange,
  inDateRange,
  legacyDateRange,
  parseDateRange,
  presetRange,
  rangeFileKey,
  rangeFromDates,
  rangeTitle,
  shiftDateRange,
  type DateRange,
} from '@/lib/compliance/date-range';
import { usePageTips } from './bits';
import { CompProvider, useComp } from './ctx';
import { MonthChart } from './MonthChart';
import { SidePanel } from './Detail';
import { ComplianceTabs } from './ComplianceTabs';
import { DateTile, Empty, FILL, FilterMenu, Island, SCard, STATUS_ORDER, StatusChip, WORD } from './spectrum';
import { CardHeadTile } from '@/components/common/CardHeadTile';
import { FiledCell, ProofCell } from './cells';
import { CategoryTabs, RowArea } from './task-marks';
import { taskHref, useClientTasks } from './task-api';
import { doneTaskRows, isTaskRow, showStat, showTasks, type Category } from './tasks';
import { filingsEmptyMessage } from './empty-copy';
import '../../css/compliances-board.css';

const CADENCES = ['all', 'monthly', 'quarterly', 'annual'] as const;
type Cadence = (typeof CADENCES)[number];
const CAD_FREQ: Record<Exclude<Cadence, 'all'>, string[]> = { monthly: ['monthly'], quarterly: ['quarterly', 'half-yearly'], annual: ['annual', 'one-time'] };
/** A task has no filing cadence: it shows under All only. */
const inCadence = (r: PortalFiling, c: Cadence) => c === 'all' || (!isTaskRow(r) && CAD_FREQ[c].includes(r.frequency.toLowerCase()));
const STATUS_KEYS: ('all' | CompStatus)[] = ['all', 'over', 'due', 'up', 'ok'];

/** Staff: submitted for review and waiting on this viewer (`awaitingMyReview`, set by the server). */
const awaitsMe = (r: object) => Boolean((r as { awaitingMyReview?: boolean }).awaitingMyReview);

function useFilingsState() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const today = todayIso();
  const nowKey = today.slice(0, 7);
  const curFy = fyStartOfMonth(nowKey);
  const fyP = Number.parseInt(params.get('fy') ?? '', 10);
  const fyParam = Number.isInteger(fyP) && fyP >= 2000 && fyP <= curFy + 2 ? fyP : null;
  const cadP = params.get('cadence');
  const cadence: Cadence = (CADENCES as readonly string[]).includes(cadP ?? '') ? (cadP as Cadence) : 'all';
  const areaP = (params.get('area') ?? 'all').toUpperCase();
  const area: AreaFilter = areaP === 'ALL' ? 'all' : AREAS.some((a) => a.id === areaP) ? (areaP as AreaFilter) : 'all';
  const stP = params.get('status');
  const status = (STATUS_KEYS.includes(stP as 'all' | CompStatus) ? stP : 'all') as 'all' | CompStatus;
  // The Date Range: a preset or custom dates; older ?fy= / ?period= / ?view=year links open the closest range.
  const rangeP = params.get('range');
  const fromP = params.get('from');
  const toP = params.get('to');
  const perP = params.get('period');
  const viewP = params.get('view');
  const range: DateRange = useMemo(
    () =>
      parseDateRange({ range: rangeP, from: fromP, to: toP }, today) ??
      legacyDateRange({ period: perP, fy: fyParam, view: viewP }, today) ??
      presetRange(DEFAULT_DATE_RANGE_KEY, today),
    [rangeP, fromP, toP, perP, fyParam, viewP, today],
  );
  // The charts cover the financial year the range ends in.
  const fy = fyStartOfIso(range.to);
  const filing = params.get('filing') ?? params.get('open');
  const catP = params.get('cat');
  const cat: Category = catP === 'statutory' || catP === 'non-statutory' ? catP : 'all';
  // Staff: only the filings submitted for review that wait on me (owner request, 14 Dec 2026).
  const mine = params.get('mine') === 'review';
  // Branches (Dec 2026): one place only. 'company' is the company's own filings; otherwise a branch key.
  const place = params.get('place');
  const set = useCallback(
    (patch: Record<string, string | null>) => {
      const next = new URLSearchParams(params.toString());
      for (const [k, v] of Object.entries(patch)) {
        if (k === 'filing') next.delete('open');
        if (v == null || v === '' || (k === 'area' && v === 'all') || (k === 'status' && v === 'all') || (k === 'cat' && v === 'all')) next.delete(k);
        else next.set(k, k === 'area' ? v.toLowerCase() : v);
      }
      const q = next.toString();
      router.replace(`${pathname}${q ? `?${q}` : ''}`, { scroll: false });
    },
    [params, router, pathname],
  );
  return { today, nowKey, curFy, fy, cadence, area, status, range, filing, cat, mine, place, set };
}

/** Whether a row belongs to the place picked in the Place filter. */
const atPlace = (r: object, place: string | null) =>
  !place || (place === 'company' ? !(r as { branchKey?: string }).branchKey : (r as { branchKey?: string }).branchKey === place);

export function CompliancesFilings() {
  const st = useFilingsState();
  const tableRef = useRef<HTMLDivElement>(null);
  return (
    <div className="cp-compliances">
      <CompProvider
        today={st.today}
        onDrillRow={(f) => st.set({ filing: f.id })}
        drillLink={{ text: 'Show in the list', onClick: () => tableRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }}
      >
        <FilingsBody st={st} tableRef={tableRef} />
      </CompProvider>
    </div>
  );
}

function FilingsBody({ st, tableRef }: { st: ReturnType<typeof useFilingsState>; tableRef: React.RefObject<HTMLDivElement | null> }) {
  const { after, go, toast, openChat, engagementId } = usePortal();
  const eng = useEngagementParam();
  const { today, openProof, openDrill } = useComp();
  const download = useDownload();
  // The PDF report opens in a preview first; Download PDF there saves it (owner, 12 Dec 2026).
  const [previewing, setPreviewing] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  usePageTips(root);
  const { fy, area, status, range, cat, mine, set } = st;
  const q = useCompFilings(fy, after);
  const tq = useClientTasks(after);
  const statAll = useMemo(() => (after ? q.data?.rows ?? [] : []), [after, q.data]);
  // A range that reaches into other financial years loads those years too (owner, 14 Dec 2026).
  const otherFys = useMemo(() => (after ? fyStartsInRange(range).filter((y) => y !== fy) : []), [after, range, fy]);
  const other = useQueries({
    queries: otherFys.map((y) => compFilingsQueryOptions(y, eng)),
    combine: (rs) => ({ rows: rs.flatMap((r) => r.data?.rows ?? []), pending: rs.some((r) => r.isPending) }),
  });
  // The filings whose due date falls in the Date Range, across every year it touches.
  const statRange = useMemo(() => {
    const seen = new Set<string>();
    return [...statAll, ...other.rows].filter((r) => {
      if (seen.has(r.id) || !inDateRange(r.dueDate, range)) return false;
      seen.add(r.id);
      return true;
    });
  }, [statAll, other.rows, range]);
  // F-2: the completed tasks, by their end date: the whole year for the charts, the range for the list.
  const doneTasks = useMemo(() => doneTaskRows(tq.data ?? []), [tq.data]);
  const taskAll = useMemo(() => doneTasks.filter((r) => fyStartOfIso(r.dueDate) === fy), [doneTasks, fy]);
  const taskRange = useMemo(() => doneTasks.filter((r) => inDateRange(r.dueDate, range)), [doneTasks, range]);
  const all = useMemo(
    () => [...(showStat(cat) ? statAll : []), ...(showTasks(cat) && area === 'all' ? taskAll : [])],
    [cat, area, statAll, taskAll],
  );
  // no ?cadence opens on All, so the page never opens on an empty frequency (CP-05)
  const cadence = st.cadence;
  const winLabel = rangeTitle(range);

  const inWindow = useMemo(
    () => [...(showStat(cat) ? statRange : []), ...(showTasks(cat) && area === 'all' ? taskRange : [])],
    [cat, area, statRange, taskRange],
  );
  const inView = useMemo(() => inWindow.filter((r) => inCadence(r, cadence)), [inWindow, cadence]);
  const table = useMemo(
    () => sortByDue(filterArea(inView, area).filter((r) => (status === 'all' || statusOf(r, today) === status) && (!mine || awaitsMe(r)) && atPlace(r, st.place))),
    [inView, area, status, mine, today, st.place],
  );
  const waitingCount = useMemo(() => inWindow.filter(awaitsMe).length, [inWindow]);
  // The places in view: the company first, then each state and branch with its own copies.
  const places = useMemo(() => {
    const seen = new Map<string, string>();
    for (const r of inWindow) {
      const f = r as { branchKey?: string; place?: string | null };
      if (f.branchKey && !seen.has(f.branchKey)) seen.set(f.branchKey, f.place ?? f.branchKey);
    }
    return [{ key: 'company', label: 'Company' }, ...[...seen].map(([key, label]) => ({ key, label })).sort((a, b) => a.label.localeCompare(b.label))];
  }, [inWindow]);
  const detail = st.filing ? statAll.find((r) => r.id === st.filing) ?? other.rows.find((r) => r.id === st.filing) ?? null : null;
  // deep link to a filing outside the years in view (?filing= / ?open=): look it up and show its whole FY
  const missing = Boolean(st.filing) && after && q.isSuccess && !other.pending && !detail;
  const lookup = useQuery({
    queryKey: ['client-compliances', 'one', st.filing],
    enabled: missing,
    queryFn: async () => {
      const res = await fetch(`/api/client/compliances?id=${encodeURIComponent(st.filing!)}${eng}`, { cache: 'no-store' });
      if (!res.ok) return null;
      return ((await res.json()) as { rows: PortalFiling[] }).rows[0] ?? null;
    },
  });
  useEffect(() => {
    if (!missing || lookup.isLoading) return;
    const f = lookup.data;
    if (f) {
      const ffy = fyStartOfIso(f.dueDate);
      if (ffy !== fy) {
        const year = fyBounds(ffy);
        set({ ...dateRangeParams(rangeFromDates(year.from, year.to, today)), fy: null, period: null, view: null, filing: f.id });
      }
    } else if (lookup.isFetched) {
      set({ filing: null });
      toast('That filing is not in your register');
    }
  }, [missing, lookup.isLoading, lookup.data, lookup.isFetched, fy, set, toast, today]);
  const onDrill = (title: string, list: PortalFiling[]) => openDrill({ kind: 'status', k: 'all', title, rows: list });

  const rangeQuery = new URLSearchParams(
    Object.entries(dateRangeParams(range)).filter((e): e is [string, string] => e[1] != null),
  ).toString();
  const exportHref = `/api/client/compliances/export?${rangeQuery}&cadence=${cadence}&area=${area}&status=${status}${eng}`;
  const pickRange = (next: DateRange) => set({ ...dateRangeParams(next), fy: null, period: null, view: null });
  const nextRange = shiftDateRange(range, 1, today);
  const canNext = nextRange.to <= fyBounds(st.curFy + 2).to;
  const calHref = `${portalHref('compliances')}?date=${range.to.slice(0, 7)}`;

  const downloadPrimary = (f: PortalFiling) => {
    if (isTaskRow(f)) return openProof(f);
    fetchProofs(f.id)
      .then((p) => {
        if (!p.length) return toast('Proof pending · SBC will upload it');
        download(proofHref(f.id, p[0]!.id));
        toast(`Download started · ${p[0]!.fileName}`);
      })
      .catch(() => toast('Could not download the proof'));
  };
  const open = (f: PortalFiling) => (isTaskRow(f) ? go(taskHref(f.task.id, f.task.boardMeetingId)) : set({ filing: f.id }));
  const statusWord = status === 'all' ? '' : WORD[status].toLowerCase();

  // C-363: the VCFO Assist state per filing, from the stored runs of the client's engagement.
  const assist = useAssistRuns({ engagementId, kind: 'filing', enabled: after });
  const assistBy = useMemo(() => latestBySubject(assist.data?.runs ?? []), [assist.data]);
  const assistSetUp = assist.data?.setUp ?? true;

  const columns: EFilingColumn<PortalFiling>[] = [
    { key: 'due', header: 'Due', width: '56px', render: (r) => <DateTile iso={r.dueDate} s={statusOf(r, today)} size="sm" /> },
    { key: 'area', header: 'Act', width: '124px', render: (r) => <RowArea r={r} /> },
    {
      key: 'name',
      header: 'Filing',
      render: (r) => (
        <span className="flex min-w-0 items-center gap-1">
          <button
            type="button"
            className="min-w-0 text-left"
            aria-label={`${r.name} · ${r.period} · open the details`}
            onClick={(e) => {
              e.stopPropagation();
              open(r);
            }}
          >
            <span className="block truncate font-medium leading-tight text-ink" title={r.name}>
              {isTaskRow(r) ? r.name : <Term code={/^Form\s/i.test(r.name) ? r.name.replace(/^Form\s+/i, '') : undefined}>{r.name}</Term>}
            </span>
            <span className="block truncate text-[12.5px] leading-tight text-ink-muted">
              {isTaskRow(r) ? r.task.deliverable?.fileName ?? r.period : r.period}
              {!isTaskRow(r) && r.place ? <span className="ml-1.5 rounded bg-identity-soft px-1.5 py-px text-[11.5px] font-medium text-identity">{r.place}</span> : null}
            </span>
          </button>
        </span>
      ),
    },
    { key: 'freq', header: 'Frequency', width: '97px', render: (r) => <span className="text-ink-muted">{r.freqLabel}</span> },
    { key: 'filed', header: 'Filed on', width: '104px', render: (r) => <FiledCell r={r} today={today} /> },
    { key: 'status', header: 'Status', width: '124px', render: (r) => <StatusChip s={statusOf(r, today)} /> },
    { key: 'assist', header: 'VCFO Assist', width: '137px', render: (r) => (assist.isLoading || isTaskRow(r) ? <span className="text-ink-faint">-</span> : <AssistChip run={assistBy.get(r.id)} setUp={assistSetUp} />) },
    {
      key: 'ref',
      header: 'Reference',
      width: '196px',
      render: (r) => (r.acknowledgementNo ? <span className="whitespace-nowrap font-mono text-[12.5px]">{r.acknowledgementNo}</span> : <span className="text-ink-faint">-</span>),
    },
    { key: 'proof', header: 'Proof', width: '110px', align: 'right', render: (r) => <ProofCell r={r} onProof={openProof} onDownload={downloadPrimary} /> },
  ];

  const headBar = (
    <>
    {/* The title on its own line, the filters on the line below, as in the prototype's grid. */}
    <header className="flex min-h-head items-center gap-2.5 px-4 py-2 md:px-5">
      <CardHeadTile title="Filings" />
      <h2 className="text-[15px] font-medium text-ink">Filings</h2>
    </header>
    {/* Before incorporation the filters would only show zeros, so the card keeps the title and the message. */}
    {after ? (
    <div className="flex flex-wrap items-center gap-2 border-b border-line-soft px-4 pb-2.5 md:px-5">
      <CategoryTabs
        allFirst
        value={cat}
        onChange={(c) => set({ cat: c, area: c === 'non-statutory' ? 'all' : area })}
        stat={statRange.length}
        ns={taskRange.length}
      />
      <DateRangeMenu
        size="sm"
        value={range}
        today={today}
        onChange={pickRange}
        onStep={(dir) => pickRange(shiftDateRange(range, dir, today))}
        canNext={canNext}
      />
      <SpectrumTabs
        label="Frequency"
        value={cadence}
        onChange={(k) => set({ cadence: k === 'all' ? null : k })}
        items={CADENCES.map((c) => ({ key: c, label: c[0]!.toUpperCase() + c.slice(1), count: inWindow.filter((r) => inCadence(r, c)).length }))}
      />
      {cat === 'non-statutory' ? null : (
        <FilterMenu
          label="Act"
          value={area === 'all' ? null : area}
          onChange={(v) => set({ area: v ?? 'all' })}
          options={AREAS.filter((a) => a.id !== 'all').map((a) => ({ value: a.id as AreaCode, label: a.label, count: inView.filter((r) => !isTaskRow(r) && r.area === a.id).length }))}
        />
      )}
      <FilterMenu
        label="Status"
        value={status === 'all' ? null : status}
        onChange={(v) => set({ status: v ?? 'all' })}
        options={STATUS_ORDER.map((s) => ({ value: s, label: WORD[s], count: filterArea(inView, area).filter((r) => statusOf(r, today) === s).length }))}
      />
      {places.length > 1 ? (
        <FilterMenu
          label="Place"
          value={st.place}
          onChange={(v) => st.set({ place: v })}
          options={places.map((p) => ({ value: p.key, label: p.label, count: inView.filter((r) => atPlace(r, p.key)).length }))}
        />
      ) : null}
      {engagementId && (waitingCount > 0 || mine) ? (
        <button
          type="button"
          aria-pressed={mine}
          onClick={() => set({ mine: mine ? null : 'review' })}
          className={cn(
            'inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-[13px] font-medium',
            mine ? 'border-brand bg-brand-soft text-brand-text' : 'border-line text-ink hover:bg-ink/[.04]',
          )}
        >
          Waiting for my review <span className="tabular-nums text-ink-muted">{waitingCount}</span>
        </button>
      ) : null}
      {area !== 'all' || status !== 'all' || mine || st.place ? (
        <button type="button" className="text-[13px] font-medium text-brand-text hover:underline" onClick={() => set({ area: 'all', status: 'all', mine: null, place: null })}>
          Clear filters
        </button>
      ) : null}
      <span className="flex items-center gap-2">
        <FilingsExportMenu
          onPick={(format) => {
            if (format === 'pdf') {
              setPreviewing(true);
              return;
            }
            download(`${exportHref}&format=${format}`);
            toast(`Download started · ${winLabel} filings (${format === 'xlsx' ? 'Excel' : 'CSV'})`);
          }}
        >
          <Button type="button" size="sm" variant="secondary" className="w-[30px] min-w-0 px-0" disabled={!after} aria-label={`Export ${winLabel} filings`} title="Export">
            <Download size={16} strokeWidth={1.6} aria-hidden />
          </Button>
        </FilingsExportMenu>
        <Button type="button" size="sm" variant="secondary" className="w-[30px] min-w-0 px-0" aria-label="Open the calendar" title="Calendar" onClick={() => go(calHref)}>
          <CalendarDays size={16} strokeWidth={1.6} aria-hidden />
        </Button>
      </span>
    </div>
    ) : null}
    </>
  );

  const emptyMessage = filingsEmptyMessage({ after, rows: all.length, category: cat, fy, currentFy: st.curFy, fyLabel: fyLabelOf(fy) });
  const body = !after ? (
    <Empty>{emptyMessage}</Empty>
  ) : q.isError ? (
    <Empty action={<Button size="sm" variant="secondary" onClick={() => void q.refetch()}>Try again</Button>}>Could not load the register</Empty>
  ) : q.isLoading || other.pending ? (
    <div className="px-4 py-4 md:px-5" aria-busy="true" aria-label="Loading filings">
      <SkeletonRows rows={5} />
    </div>
  ) : emptyMessage ? (
    <Empty>{emptyMessage}</Empty>
  ) : (
    <div>
      <EFilingGrid
        caption={`Filings · ${winLabel}`}
        columns={columns}
        rows={table}
        rowKey={(r) => r.id}
        onRowClick={open}
        pageSize={10}
        minWidth={1100}
        stickyFirstColumn
        rowClassName={(r) =>
          cn(
            r.id === st.filing && 'bg-brand-soft',
            (statusOf(r, today) === 'over' || (r.filedOn && r.filedOn > r.dueDate)) && 'text-danger',
          ) || undefined
        }
        empty={
          <span className="inline-flex flex-wrap items-center justify-center gap-3">
            {status === 'over' ? 'Nothing overdue' : `No ${statusWord ? `${statusWord} ` : ''}filings in ${winLabel}`}
            {status !== 'over' ? (
              <button type="button" className="text-[13px] font-medium text-brand-text hover:underline" onClick={() => openChat(`Why are there no ${statusWord ? `${statusWord} ` : ''}filings in ${winLabel}?`)}>
                Ask VCFO why
              </button>
            ) : null}
          </span>
        }
      />
    </div>
  );

  return (
    <div className="cp-comp-root page" ref={root}>
      <ComplianceTabs current="filings" />
      <Island className="grid gap-5">
        {after && all.length ? (
          <div className="grid gap-5 md:grid-cols-2">
            <MonthChart rows={all} fy={fy} today={today} onDrill={onDrill} />
            <AreaCard rows={all} onDrill={onDrill} />
          </div>
        ) : null}
        <section ref={tableRef} className="min-w-0 overflow-visible rounded-md border-1.5 border-line bg-surface-raised">
          {headBar}
          {body}
        </section>
      </Island>
      {detail ? <SidePanel f={detail} onClose={() => set({ filing: null })} /> : null}
      <PdfPreviewModal
        open={previewing}
        onOpenChange={setPreviewing}
        title="Filing Status Report"
        chips={[winLabel]}
        load={() => fetchPdf(`${exportHref}&format=pdf`, `filings-${rangeFileKey(range)}.pdf`)}
      />
    </div>
  );
}

/** The portal's PDF report for the preview, named as the route names it. */
async function fetchPdf(href: string, fallback: string): Promise<PreviewFile> {
  const res = await fetch(href);
  if (!res.ok) throw new Error('The PDF could not be made');
  const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1];
  return { blob: await res.blob(), fileName: name ?? fallback };
}

/**
 * Progress by act (prototype AreaCard, R-25): one 6px stacked bar per area for the whole financial
 * year, "GST · 3 of 5 filed" over it and a legend row per status with its count. A bar opens the
 * drill-down with that area's filings on the status tabs.
 */
function AreaCard({ rows, onDrill }: { rows: PortalFiling[]; onDrill: (title: string, list: PortalFiling[]) => void }) {
  const { today } = useComp();
  const stat = rows.filter((r) => !isTaskRow(r));
  const tasks = rows.filter(isTaskRow);
  const areas: Array<AreaCode | 'TASK'> = [...AREA_ORDER.filter((a) => stat.some((r) => r.area === a)), ...(tasks.length ? (['TASK'] as const) : [])];
  return (
    <SCard title="Progress by act">
      <ul className="grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2">
        {areas.map((a) => {
          const rs = a === 'TASK' ? tasks : stat.filter((r) => r.area === a);
          const filed = rs.filter((r) => r.filedOn).length;
          const L = a === 'TASK' ? 'Tasks' : AREA_LABEL[a];
          const parts = STATUS_ORDER.map((s) => ({ s, n: rs.filter((r) => statusOf(r, today) === s).length })).filter((p) => p.n > 0);
          return (
            <li key={a}>
              <button
                type="button"
                onClick={() => onDrill(`${L} filings`, rs)}
                aria-label={`${L}: ${filed} of ${rs.length} filed. Show the rows`}
                className="-m-1.5 grid w-[calc(100%+12px)] gap-2 rounded-md p-1.5 text-left hover:bg-surface-sunken"
              >
                <span className="text-[13px] text-ink-muted">
                  {L} · {filed} of {rs.length} filed
                </span>
                <span className="flex h-1.5 w-full gap-0.5 overflow-hidden rounded-bar" aria-hidden>
                  {parts.map((p) => (
                    <i key={p.s} className={cn('block h-full rounded-[2px]', FILL[p.s])} style={{ width: `${(p.n / Math.max(1, rs.length)) * 100}%` }} />
                  ))}
                </span>
                <span className="grid gap-1">
                  {parts.map((p) => (
                    <span key={p.s} className="flex items-center gap-2 text-[12.5px] text-ink-2">
                      <i className={cn('h-2 w-2 flex-none rounded-[2px]', FILL[p.s])} aria-hidden />
                      <span className="flex-1">{WORD[p.s]}</span>
                      <span className="tabular-nums text-ink-muted">{p.n}</span>
                    </span>
                  ))}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </SCard>
  );
}
