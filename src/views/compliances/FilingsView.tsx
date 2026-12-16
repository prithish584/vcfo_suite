'use client';

import { GlossaryText } from '@/components/ask/GlossaryTerm';
import { remindWithEmail } from '@/hooks/use-remind-client';
import { WhatsThisButton } from '@/components/ask/WhatsThisButton';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { AlertTriangle, BellRing, CalendarDays, ChevronDown, ChevronLeft, ChevronRight, CircleCheck, Clock, Download, ListChecks, Search, ShieldCheck } from 'lucide-react';
import { PageTransition } from '@/components/shell/PageTransition';
import { SEO } from '@/components/SEO';
import { EFilingGrid, type EFilingColumn } from '@/components/dash/EFilingGrid';
import { DashDonut, DashSection } from '@/components/dash/DashSection';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Modal } from '@/components/ui/modal';
import { AreaPill } from '@/components/ui/spectrum-chip';
import { SpectrumTabs } from '@/components/ui/spectrum-tabs';
import { SubmitBlockNote } from '@/components/ui/submit-block';
import { firstBlocker } from '@/lib/submit-block';
import { SkeletonRows } from '@/components/ui/empty-state';
import { FilterChip, FilterChipRow, type FilterRowChip } from '@/components/ui/filter-chip';
import { Term } from '@/components/ui/term';
import { initialsOf } from '@/components/ui/avatar-stack';
import { BULK_BUTTON, type BulkAction } from '@/components/ui/bulk-bar';
import { FilingsExportMenu } from '@/components/compliances/FilingsExportMenu';
import type { ReportFormat } from '@/lib/compliance/filing-report/filing-report';
import { downloadFilingsExport, fetchFilingsExport, toReportRows, type ExportRequest } from '@/views/compliances/filings-export';
import { FilingsDashboard } from '@/components/compliances/FilingsDashboard';
import { useDashboardRanges } from '@/views/compliances/use-dashboard-ranges';
import { PdfPreviewModal } from '@/components/compliances/PdfPreviewModal';
import { toastUndo } from '@/components/ui/undo-toast';
import { useQueries, useQueryClient } from '@tanstack/react-query';
import { OnTimeColumns } from '@/components/compliances/OnTimeColumns';
import {
  PreIncorporationNotice,
} from '@/components/compliances/PreIncorporationNotice';
import { useApp } from '@/context/AppContext';
import { isFirmWideAdmin } from '@/lib/auth';
import { filingsQueryOptions, useFilings } from '@/hooks/use-filings';
import { compFilingsQueryOptions, useCompFilings, useEngagementParam } from '@/components/client-portal/pages/compliances/api';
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
  rangeMatrixKind,
  rangeTitle,
  shiftDateRange,
  type DateRange,
} from '@/lib/compliance/date-range';
import { errorMessage, toastError, toastInfo, toastSuccess } from '@/lib/toast-errors';
import { FILING_CHECK_STATUS } from '@/lib/compliance-tasks/approval-chain';
import type { PortalFiling } from '@/lib/client-portal/compliances';
import {
  buildMatrix,
  filingStatus,
  financialYearForDate,
  financialYearLabel,
  financialYearMonths,
  financialYearQuarters,
  monthKeyOf,
  parseFyParam,
  parseMonthParam,
  quarterForMonthKey,
  rowsInFinancialYear,
  sortByDueDate,
  todayIST,
  type FilingRow,
} from '@/lib/compliance/filings';
import { cn } from '@/lib/utils';
import {
  ALL_COMPANIES,
  normaliseCompanyParam,
  pickedCompany,
  rowsForCompany,
  rowsInScope,
  soleCompany,
  type ComplianceScope,
} from '@/views/compliances/compliance-scope';
import {
  CHART_STATUSES,
  FILING_WORD,
  STATUS_FILL,
  STATUS_STROKE,
  areaLabel,
  emptyCounts,
  filingWord,
  plainDate,
} from '@/lib/compliance/spectrum-status';
import {
  CompactChip,
  DateTile,
  FiledBar,
  FilingBand,
  FilterStrip,
  Swatch,
  StatusCell,
  type StripItem,
} from '@/views/compliances/spectrum-parts';
import { areaSwatch } from '@/views/compliances/area-swatch';
import { FilingProofCell, FilingWindowCell } from '@/views/compliances/filing-actions';
import { useMayWriteFilings, useRegister } from '@/views/compliances/use-register';
import { CatFilterTabs } from '@/components/compliances/CategoryTabs';
import { FileBadge, fileType } from '@/components/ui/file-badge';
import { openTaskAttachment, useTasks, type TaskRowDto } from '@/views/compliances/tasks/api';
import { INTERNAL_AREA, fyRange, taskAsFilingRow, taskIdOfRow } from '@/views/compliances/tasks/task-calendar';
import { statHref, taskHref } from '@/views/compliances/tasks/task-list';
import { showStat, showTasks, type CatFilter } from '@/views/compliances/tasks/task-model';
import { GroupedGrid, HeadCard, KeyHint, useListKeys, type GridColumn, type GridGroup } from '@/views/compliances/grouped-grid';
import { ClientTile, PortalLink } from '@/views/compliances/identity';
import { ComplianceMatrix } from '@/views/compliances/ComplianceMatrix';
import {
  BOARD_STATUS_OPTIONS,
  REGULATORS,
  boardWord,
  groupByClient,
  groupByFiling,
  isBoardTile,
  matchesStatus,
  matchesTile,
  noteFor,
  onTimeByMonth,
  parseBoardStatus,
  parseRegulator,
  regulatorCounts,
  regulatorOf,
  tileCounts,
  tileSubs,
  type BoardGroup,
  type BoardTile,
} from '@/views/compliances/filings-board';

/** The register shows a Client column only while more than one company is on the sheet. */
type RegisterColumnsMode = { company: boolean };
const ONE_COMPANY: RegisterColumnsMode = { company: false };

/**
 * The Dashboard (default, owner 12 Dec 2026: the screen the Filing Status Report PDF copies), then
 * the views of the list (C-05): grouped by filing, grouped by client, the flat register, and, for
 * staff, the clients × compliances matrix.
 */
type BoardTab = 'dashboard' | 'filing' | 'client' | 'all' | 'matrix';

const TILE_LABEL: Record<Exclude<BoardTile, ''>, string> = {
  month: 'Due this month',
  filed: 'Filed this month',
  week: 'Due in 7 days',
  late: 'Overdue',
};

/** Staff roles that may send a client reminder (`POST /api/engagements/:id/remind`). */
const REMIND_ROLES = new Set(['super_admin', 'admin', 'manager', 'intern']);
const MAY_REOPEN_ROLES = new Set(['super_admin', 'admin', 'manager']);

/** Months in the "On time vs late" columns. */
const ON_TIME_MONTHS = 6;

/**
 * FILINGS — the compliance register, one view for every role (VCFO Spectrum
 * C-05 to C-07, C-0118, C-0121).
 *
 * The caller passes its shell's base path (so links stay inside that role's
 * routes) and the `scope` it already holds. WHAT it shows is decided by
 * `getFilings`, which scopes by `AuthContext` — the client's register and the
 * super admin's are this component reading the same rows.
 *
 * Layout (prototype FilingsScreen): the view tabs share one row with the period controls (the
 * Date Range menu with its previous and next arrows, Export, Calendar); four KPI tiles with a
 * line under each that toggle their filter; a search box and filter chips for act, status, lead
 * and client; then the list. The Date Range (owner, 14 Dec 2026, Zoho's report filter) holds the
 * filings due inside it, of every cadence: Today, This Week, This Month (the default), Month To
 * Date, the financial quarter and year (April to March) and their to-date ranges, the previous
 * day, week, month, quarter and year, or Custom dates. "By filing" bands each filing (one
 * obligation and due date) with its client rows, "By client" bands each company, and "All
 * filings" is the flat register (with row selection and the bulk bar), or, for a whole quarter or
 * year, the period matrix. The rail has "On time vs late" (C4), "By act" for all six regulators,
 * and "Filings by status". The Dashboard tab steps through financial years instead; its panels
 * keep their own From / To ranges.
 *
 * URL state: `?tab=`, `?kpi=`, `?area=` (a regulator, shown as its act), `?status=`, `?lead=`,
 * `?company=`, `?range=` (a preset, or `custom` with `?from=` and `?to=`), `?fy=` (the
 * Dashboard's year), `?matrix=1`. Older links with `?cadence=`, `?period=` or `?view=year` open
 * the closest range.
 *
 * The pre-COI notice appears for a company in `scope.preIncorporationIds`
 * (derived by the caller from `isIncorporated`); on "All companies" the
 * portfolio keeps its real rows and prints at most the one-line count.
 */
const FILINGS_MEMORY_KEY = 'vcfo:remember:filings:params';
type FilingsMemory = { range: string; from: string; to: string; area: string; status: string; lead: string };

function readFilingsMemory(): FilingsMemory | null {
  try {
    const raw: unknown = JSON.parse(window.localStorage.getItem(FILINGS_MEMORY_KEY) ?? 'null');
    if (typeof raw !== 'object' || raw === null) return null;
    const o = raw as Record<string, unknown>;
    const pick = (k: string) => (typeof o[k] === 'string' ? (o[k] as string) : '');
    // A page saved before the Date Range kept a cadence: it opens the matching range.
    const legacy = ({ monthly: 'this_month', quarterly: 'this_quarter', annual: 'this_year' } as Record<string, string>)[pick('cadence')] ?? '';
    const mem = { range: pick('range') || legacy, from: pick('from'), to: pick('to'), area: pick('area'), status: pick('status'), lead: pick('lead') };
    return Object.values(mem).some(Boolean) ? mem : null;
  } catch {
    return null;
  }
}

function writeFilingsMemory(mem: FilingsMemory): void {
  try {
    window.localStorage.setItem(FILINGS_MEMORY_KEY, JSON.stringify(mem));
  } catch {
    // Private mode: the filters are just not remembered.
  }
}

export function FilingsView({
  basePath,
  scope,
  hrefs,
}: {
  basePath: string;
  scope: ComplianceScope;
  /** Where a filing or a task opens when the shell has no obligation pages (super admin Practice). */
  hrefs?: { record?: (row: FilingRow) => string; task?: (t: TaskRowDto) => string };
}) {
  const router = useRouter();
  const params = useSearchParams();
  const now = useMemo(() => new Date(), []);
  const { user, internOptions, teamMembers } = useApp();
  const { engagements } = scope;
  const sole = soleCompany(engagements);

  const legacyYear = params.get('view') === 'year';
  const matrixOn = legacyYear || params.get('matrix') === '1';
  const fyFromUrl = parseFyParam(params.get('fy'));
  const periodParam = parseMonthParam(params.get('period'));
  const companyId = sole ? sole.id : normaliseCompanyParam(params.get('company'), engagements);
  const tabParam = params.get('tab');
  // A matrix link on the client side opens the By filing list, as before the Dashboard tab.
  const tab: BoardTab =
    tabParam === 'filing' || tabParam === 'client' || tabParam === 'all' || (tabParam === 'matrix' && scope.audience === 'staff')
      ? tabParam
      : tabParam === 'matrix'
        ? 'filing'
        : 'dashboard';
  // The matrix has its own This month / Quarter / Year tabs, all in the current financial year.
  const matrixTab = tab === 'matrix';
  const tileParam = params.get('kpi');
  const tile: BoardTile = isBoardTile(tileParam) ? tileParam : '';
  const regulator = parseRegulator(params.get('area'));
  const status = parseBoardStatus(params.get('status'));
  const leadParam = params.get('lead')?.trim() ?? '';
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();

  const currentFy = financialYearForDate(now);
  const todayIso = todayIST(now);
  // The Date Range of the list tabs (owner, 14 Dec 2026): `?range=` (a preset) or
  // `?range=custom&from=&to=`. Older links (`?cadence=`, `?period=`, `?fy=`, `?view=year`) open the
  // closest range; with none of them the page opens on This Month.
  const range: DateRange = useMemo(
    () =>
      parseDateRange({ range: params.get('range'), from: params.get('from'), to: params.get('to') }, todayIso) ??
      legacyDateRange({ cadence: params.get('cadence'), period: periodParam, fy: fyFromUrl, view: params.get('view') }, todayIso) ??
      presetRange(DEFAULT_DATE_RANGE_KEY, todayIso),
    [params, periodParam, fyFromUrl, todayIso],
  );
  // The financial year of the sheet: the Dashboard steps through `?fy=`; the list tabs take the year
  // the range ends in, which is also the year the KPI tiles and the matrix count.
  const fyStartYear = matrixTab
    ? currentFy.startYear
    : tab === 'dashboard'
      ? fyFromUrl ?? (periodParam ? financialYearForDate(new Date(`${periodParam}-01T00:00:00Z`)).startYear : currentFy.startYear)
      : fyStartOfIso(range.to);
  const nowMonthKey = monthKeyOf(todayIso)!;

  const query_ = useFilings({ fyStartYear });
  // A range that reaches into other financial years (Previous Year in early April, a custom range)
  // loads those years' filings too, scoped like the page.
  const otherFys = useMemo(
    () => (tab === 'dashboard' || matrixTab ? [] : fyStartsInRange(range).filter((fy) => fy !== fyStartYear)),
    [tab, matrixTab, range, fyStartYear],
  );
  const otherYearRows = useQueries({
    queries: otherFys.map((fy) => filingsQueryOptions({ fyStartYear: fy })),
    combine: (results) => ({ rows: results.flatMap((r) => r.data?.rows ?? []), pending: results.some((r) => r.isPending) }),
  });
  const engParam = useEngagementParam();
  const otherYearFacts = useQueries({
    queries: otherFys.map((fy) => compFilingsQueryOptions(fy, engParam)),
    combine: (results) => results.flatMap((r) => r.data?.rows ?? []),
  });
  // F-1: All, Statutory, Non-statutory (`?cat=`). F-2: a non-statutory row is a completed task with its deliverable.
  const catParam = params.get('cat');
  const cat: CatFilter = catParam === 'statutory' || catParam === 'non-statutory' ? catParam : 'all';
  // Done tasks of the sheet's year and of the range, whichever reach further.
  const sheetYear = fyRange(fyStartYear);
  const doneTasks = useTasks({
    done: true,
    from: tab === 'dashboard' || range.from > sheetYear.from ? sheetYear.from : range.from,
    to: tab === 'dashboard' || range.to < sheetYear.to ? sheetYear.to : range.to,
  });
  // The Mine / Team switch (managers, admins) narrows the rows to the clients it keeps.
  const narrowedTo = scope.narrowedTo;
  const taskById = useMemo(
    () => new Map(rowsInScope((doneTasks.data?.tasks ?? []).filter((t) => !t.hidden), { narrowedTo }).map((t) => [t.id, t])),
    [doneTasks.data?.tasks, narrowedTo],
  );
  const statRows = useMemo(() => rowsInScope(query_.data?.rows ?? [], { narrowedTo }), [query_.data?.rows, narrowedTo]);
  const otherStatRows = useMemo(() => rowsInScope(otherYearRows.rows, { narrowedTo }), [otherYearRows.rows, narrowedTo]);
  const taskRows = useMemo(() => [...taskById.values()].map(taskAsFilingRow), [taskById]);
  // F-3: everything below (tiles, groups, donut, regulator bars) reads these rows, so it follows the filter.
  const allRows = useMemo(
    () => [...(showStat(cat) ? statRows : []), ...(showTasks(cat) ? taskRows : [])],
    [cat, statRows, taskRows],
  );
  // The side-table facts (ARN, data received, preparing, proofs) for the Note, Status and Proof columns.
  const facts = useCompFilings(fyStartYear);
  const details = useMemo(() => {
    const map = new Map<string, PortalFiling>();
    for (const f of [...(facts.data?.rows ?? []), ...otherYearFacts]) map.set(f.id, f);
    return map;
  }, [facts.data?.rows, otherYearFacts]);
  // This FY and the last, for the "On time vs late" months (the cache Obligations shares).
  const history = useRegister(now);

  const months = useMemo(() => financialYearMonths(fyStartYear), [fyStartYear]);
  const quarters = useMemo(() => financialYearQuarters(fyStartYear), [fyStartYear]);
  const fyRows = useMemo(() => rowsInFinancialYear(allRows, fyStartYear), [allRows, fyStartYear]);
  const companyRows = useMemo(() => rowsForCompany(fyRows, companyId), [fyRows, companyId]);
  // The rows the Date Range holds, by due date, with filings of every cadence and from every year it touches.
  const windowRows = useMemo(() => {
    const own = allRows.filter((row) => inDateRange(row.dueDate, range));
    const ids = new Set(own.map((row) => row.id));
    const other = showStat(cat) ? otherStatRows.filter((row) => inDateRange(row.dueDate, range) && !ids.has(row.id)) : [];
    return sortByDueDate(rowsForCompany([...own, ...other], companyId));
  }, [allRows, otherStatRows, cat, range, companyId]);
  // A KPI tile counts the company's whole sheet, so a picked tile replaces the period window.
  const baseRows = useMemo(
    () => (tile ? companyRows.filter((row) => matchesTile(row, tile, now)) : windowRows),
    [tile, companyRows, windowRows, now],
  );

  // Lead of each row: the engagement's lead, named from the team list.
  const leadIdOf = useMemo(() => new Map(engagements.map((e) => [e.id, e.internId ?? ''])), [engagements]);
  const people = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of [...internOptions, ...teamMembers]) if (p?.id && !map.has(p.id)) map.set(p.id, p.name);
    return map;
  }, [internOptions, teamMembers]);
  const leadName = (row: FilingRow) => people.get(leadIdOf.get(row.engagementId) ?? '') ?? '';
  // A lead's register holds only their own filings (`leadOwns` in the repository): no Lead column.
  const showLead = scope.audience === 'staff' && user?.role !== 'intern';
  const leadChip = showLead;
  const leadOptions = useMemo(() => {
    const ids = new Set(baseRows.map((row) => leadIdOf.get(row.engagementId) ?? '').filter(Boolean));
    return [...ids]
      .map((id) => ({ value: id, label: people.get(id) ?? '' }))
      .filter((o) => o.label)
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [baseRows, leadIdOf, people]);
  const lead = leadChip && leadOptions.some((o) => o.value === leadParam) ? leadParam : '';

  const chipMatch = (row: FilingRow, withRegulator = true) =>
    (!withRegulator || !regulator || regulatorOf(row) === regulator) &&
    matchesStatus(row, status, now, details.get(row.id)) &&
    (!lead || leadIdOf.get(row.engagementId) === lead) &&
    (!q || row.particular.toLowerCase().includes(q) || row.companyName.toLowerCase().includes(q));
  const shownRows = baseRows.filter((row) => chipMatch(row));
  // The compliances matrix: statutory rows of the client in view through the regulator, lead and
  // search filters. Status and the KPI tiles do not apply, so a cell always shows its true state.
  const complianceMatrixRows = rowsForCompany(statRows, companyId).filter(
    (row) =>
      (!regulator || regulatorOf(row) === regulator) &&
      (!lead || leadIdOf.get(row.engagementId) === lead) &&
      (!q || row.particular.toLowerCase().includes(q) || row.companyName.toLowerCase().includes(q)),
  );
  // The matrices plot every period of the year, so they take the year's rows through the same filters.
  const matrixRows = companyRows.filter((row) => chipMatch(row));
  // A whole quarter or year (or a quarter or year to date) may switch the register to its period matrix.
  const matrixKind = rangeMatrixKind(range);
  const mayMatrix = !tile && matrixKind !== null;
  const useMatrix = tab === 'all' && mayMatrix && matrixOn;

  const picked = pickedCompany(engagements, companyId);
  const pickedPreIncorporation = picked && scope.preIncorporationIds.has(picked.id) ? picked : null;
  const columnsMode: RegisterColumnsMode = { company: companyId === ALL_COMPANIES };

  const setParams = (next: Record<string, string | null>) => {
    const search = new URLSearchParams(params.toString());
    for (const [key, value] of Object.entries(next)) {
      if (value === null || value === '') search.delete(key);
      else search.set(key, value);
    }
    router.replace(`${basePath}/filings?${search.toString()}`, { scroll: false });
  };

  // P27: the period and the regulator, status and lead filters come back when the page opens with no
  // params of its own. A link with params (a calendar cross-link, a tile) always wins.
  const firstRun = useRef(true);
  useEffect(() => {
    const cur = {
      range: params.get('range') ?? '',
      from: params.get('from') ?? '',
      to: params.get('to') ?? '',
      area: params.get('area') ?? '',
      status: params.get('status') ?? '',
      lead: params.get('lead') ?? '',
    };
    if (firstRun.current) {
      firstRun.current = false;
      const own = ['range', 'from', 'to', 'cadence', 'area', 'status', 'lead', 'period', 'fy', 'kpi', 'view', 'matrix', 'tab', 'cat', 'company'];
      if (!own.some((k) => params.has(k))) {
        const saved = readFilingsMemory();
        if (saved) {
          setParams({ range: saved.range, from: saved.from, to: saved.to, area: saved.area, status: saved.status, lead: saved.lead });
          return;
        }
      }
    }
    writeFilingsMemory(cur);
    // setParams only reads the URL; the six values are what this effect follows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  // Picking or stepping a range replaces the older period params, so the URL holds one source of truth.
  const pickRange = (next: DateRange) =>
    setParams({ ...dateRangeParams(next), cadence: null, period: null, fy: null, view: null, kpi: null });
  // The arrows stop at the end of the year after next, as the FY stepper did.
  const lastDay = fyBounds(currentFy.startYear + 2).to;
  const nextRange = shiftDateRange(range, 1, todayIso);

  const listTitle = tile ? TILE_LABEL[tile] : tab === 'client' ? 'Clients' : 'Filings';
  // The range sits beside the list title; a tile counts the whole year, so it shows the year only.
  const periodMeta = tile ? financialYearLabel(fyStartYear) : rangeTitle(range);
  // The Export report names the period and the year in its notes.
  const fyLabel = financialYearLabel(fyStartYear);
  const periodShort = tile ? TILE_LABEL[tile] : periodMeta;
  const calendarQuery = picked && !sole ? `?company=${picked.id}` : '';
  const exportRows = useMatrix ? matrixRows : shownRows;
  // The Dashboard counts the company's statutory filings for the whole FY; done tasks are not filings.
  const dashRows = useMemo(() => companyRows.filter((row) => !taskIdOfRow(row)), [companyRows]);
  const dashReportRows = useMemo(() => toReportRows(dashRows, now, details), [dashRows, now, details]);
  // The From / To ranges of the dashboard panels; the Export PDF of the dashboard uses them too.
  const dashRanges = useDashboardRanges({ fyStartYear, companyId, narrowedTo, includeStatutory: showStat(cat), now });

  const counts = useMemo(() => {
    const c = emptyCounts();
    for (const row of baseRows) c[filingStatus(row, now)] += 1;
    return c;
  }, [baseRows, now]);

  // C-06: the four tiles count the company's sheet for this financial year.
  const kpi = useMemo(() => tileCounts(companyRows, now), [companyRows, now]);
  const subs = useMemo(() => tileSubs(companyRows, now), [companyRows, now]);
  const strip: StripItem[] = [
    { key: 'month', label: 'Due this month', value: kpi.month, Icon: CalendarDays, sub: subs.month },
    { key: 'filed', label: 'Filed', value: kpi.filed, Icon: CircleCheck, valueClass: 'text-positive', sub: subs.filed },
    { key: 'week', label: 'Due in 7 days', value: kpi.week, Icon: Clock, valueClass: 'text-warning', sub: subs.week },
    { key: 'late', label: 'Overdue', value: kpi.late, Icon: AlertTriangle, valueClass: 'text-danger', sub: subs.late },
  ];

  const byFiling = groupByFiling(baseRows, shownRows, now);
  const byClient = groupByClient(baseRows, shownRows, now);
  // The regulator bars ignore the regulator chip, so every bar stays a way to switch to it.
  const regulators = regulatorCounts(baseRows.filter((row) => chipMatch(row, false)), now);
  const historyRows = useMemo(() => rowsForCompany(rowsInScope(history.rows, { narrowedTo }), companyId), [history.rows, companyId, narrowedTo]);
  const onTime = useMemo(() => onTimeByMonth(historyRows, now, ON_TIME_MONTHS), [historyRows, now]);
  const onTimeFiled = onTime.reduce((n, m) => n + m.onTime + m.late, 0);
  const onTimePct = onTimeFiled ? Math.round((onTime.reduce((n, m) => n + m.onTime, 0) / onTimeFiled) * 100) : null;

  const companySet = !sole && companyId !== ALL_COMPANIES;
  const anyFilter = !!(regulator || status || lead || tile || q || companySet);
  const clearAll = () => {
    setQuery('');
    setParams({ area: null, status: null, lead: null, kpi: null, company: null });
  };

  // A filing opens the statutory detail page of that client's period; a task row opens its task page.
  const recordHref = (row: FilingRow) => {
    const taskId = taskIdOfRow(row);
    const task = taskId ? taskById.get(taskId) : undefined;
    if (task) return hrefs?.task?.(task) ?? taskHref(basePath, task.id, task.boardMeetingId);
    return hrefs?.record?.(row) ?? statHref(basePath, row.obligationId, row.id);
  };
  // Category counts of the window in view (F-1).
  const inWindow = (row: FilingRow) => inDateRange(row.dueDate, range) && (companyId === ALL_COMPANIES || row.engagementId === companyId);
  const catStat = statRows.filter(inWindow).length;
  const catTasks = taskRows.filter(inWindow).length;
  const internalRows = baseRows.filter((row) => row.compliance === INTERNAL_AREA && chipMatch(row, false));

  // E-01: Remind through the one-click reminder route, one filing at a time, then one toast.
  const mayRemind = scope.audience === 'staff' && REMIND_ROLES.has(user?.role ?? '');
  const [reminding, setReminding] = useState(false);
  const remindRows = async (rows: FilingRow[]) => {
    const open = rows.filter((row) => !row.filedOn);
    if (open.length === 0) {
      toastInfo(rows.length === 1 ? 'Already filed' : 'These filings are already filed');
      return;
    }
    setReminding(true);
    let sent = 0;
    let limited = 0;
    let failed = 0;
    let cancelled = 0;
    // GL-07: each reminder opens the "Send email" pop-up; only its Send sends.
    for (const row of open) {
      const outcome = await remindWithEmail({ engagementId: row.engagementId, itemKey: `filing:${row.id}`, title: row.particular }, { quiet: true });
      if (outcome === 'sent') sent += 1;
      else if (outcome === 'limited') limited += 1;
      else if (outcome === 'cancelled') cancelled += 1;
      else failed += 1;
    }
    setReminding(false);
    if (!sent && !limited && !failed && cancelled) return;
    const many = (n: number) => `${n} ${n === 1 ? 'filing' : 'filings'}`;
    const rest = [limited ? `${many(limited)} already reminded today` : '', failed ? `${many(failed)} could not be sent` : '']
      .filter(Boolean)
      .join(' · ');
    if (sent) toastSuccess(sent === 1 && open.length === 1 ? `Reminder sent · ${open[0]!.particular}` : `Reminders sent · ${many(sent)}`, rest || undefined);
    else if (failed) toastError('Could not send the reminders', rest);
    else toastInfo('Already reminded today', rest);
  };
  // E-01: Mark filed through PATCH /api/filings/:id/status. The person picks the filed-on date
  // first (today by default, never later than today), because a filing is often recorded days
  // after it was made. A manager or admin may undo it, which reopens the same filings.
  const queryClient = useQueryClient();
  const [filing, setFiling] = useState(false);
  const [fileAsk, setFileAsk] = useState<FilingRow[] | null>(null);
  const [filedOnDraft, setFiledOnDraft] = useState('');
  // Why Mark filed is off; the reason moves to the date field.
  const markFiledBlocker = firstBlocker([{ when: !filedOnDraft, reason: 'Pick the filing date', to: 'filings-mark-filed-on' }]);
  // Approval chain: a lead's or manager's Mark filed sends the filing details for the check, so
  // the count of filings filed and the count sent for the check are kept apart.
  const lastSentForCheck = useRef<string[]>([]);
  const setFiled = async (ids: string[], action: 'file' | 'reopen', filedOn?: string) => {
    let done = 0;
    const checks: string[] = [];
    for (const id of ids) {
      try {
        const res = await fetch(`/api/filings/${encodeURIComponent(id)}/status`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(action === 'file' && filedOn ? { action, filedOn } : { action }),
        });
        if (res.ok) {
          const body = (await res.json().catch(() => ({}))) as { row?: { status?: string } };
          if (body.row?.status === FILING_CHECK_STATUS) checks.push(id);
          else done += 1;
        }
      } catch {
        /* counted as not done */
      }
    }
    lastSentForCheck.current = checks;
    await queryClient.invalidateQueries();
    return done + checks.length;
  };
  const markFiledRows = (rows: FilingRow[]) => {
    const open = rows.filter((row) => !row.filedOn);
    if (open.length === 0) {
      toastInfo(rows.length === 1 ? 'Already filed' : 'These filings are already filed');
      return;
    }
    setFiledOnDraft(todayIST());
    setFileAsk(open);
  };
  const confirmMarkFiled = async () => {
    const open = fileAsk ?? [];
    const filedOn = filedOnDraft;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(filedOn) || filedOn > todayIST()) {
      toastError('Pick a filed-on date', 'The date cannot be later than today.');
      return;
    }
    setFileAsk(null);
    if (open.length === 0) return;
    setFiling(true);
    const ids = open.map((row) => row.id);
    const done = await setFiled(ids, 'file', filedOn);
    setFiling(false);
    if (!done) {
      toastError('Could not mark the filings filed');
      return;
    }
    const sentIds = lastSentForCheck.current;
    const checks = sentIds.length;
    if (checks === done) {
      toastSuccess(done === 1 ? 'Sent for the filing check' : `Sent for the filing check · ${done} filings`, 'The manager checks the filing details next.');
      return;
    }
    const filedCount = done - checks;
    const text = filedCount === 1 && open.length === 1 ? `Marked filed · ${open[0]!.particular}` : `Marked filed · ${filedCount} filings`;
    const sub = checks ? `${checks} sent for the filing check.` : undefined;
    if (MAY_REOPEN_ROLES.has(user?.role ?? '')) toastUndo(sub ? `${text} · ${sub}` : text, () => void setFiled(ids.filter((id) => !sentIds.includes(id)), 'reopen'));
    else toastSuccess(text, sub);
  };
  const [exporting, setExporting] = useState(false);
  /** What is filtering the list on screen, in words, for the report's notes. */
  const activeFilters = (): string[] =>
    [
      `Period: ${periodShort}`,
      picked ? `Client: ${picked.companyName}` : '',
      cat !== 'all' ? `Type: ${cat}` : '',
      regulator ? `Act: ${REGULATORS.find((r) => r.key === regulator)?.label ?? regulator}` : '',
      status ? `Status: ${BOARD_STATUS_OPTIONS.find((o) => o.value === status)?.label ?? status}` : '',
      lead ? `Lead: ${people.get(lead) ?? lead}` : '',
      q ? `Search: ${query.trim()}` : '',
    ].filter(Boolean);
  // The PDF report opens in a preview first; Download PDF there saves it (owner, 12 Dec 2026).
  const [preview, setPreview] = useState<{ request: ExportRequest; chips: string[] } | null>(null);
  /** The Export menu: the Excel or PDF report, or the raw CSV, of the rows given. */
  const runExport = (format: ReportFormat, rows: FilingRow[], fileKey: string, filters: string[] = activeFilters(), extra: Pick<ExportRequest, 'ranges' | 'otherYears'> = {}) => {
    const request: ExportRequest = { format, rows: toReportRows(rows, now, details), fileKey, filters, fyLabel, ...extra };
    if (format === 'pdf') {
      const clients = new Set(rows.map((r) => r.companyName));
      setPreview({ request, chips: [clients.size === 1 ? [...clients][0]! : `${clients.size} clients`, fyLabel, `${rows.length} ${rows.length === 1 ? 'filing' : 'filings'}`] });
      return;
    }
    setExporting(true);
    downloadFilingsExport(request)
      .then(() => toastSuccess(`Export ready · ${rows.length} ${rows.length === 1 ? 'filing' : 'filings'}`))
      .catch((e: unknown) => toastError('Could not export', errorMessage(e)))
      .finally(() => setExporting(false));
  };
  const bulkActions = (picked: FilingRow[]): BulkAction[] => {
    // Task rows are done tasks: Remind and Mark filed act on filings only.
    const rows = picked.filter((row) => !taskIdOfRow(row));
    return bulkFor(rows, picked);
  };
  const bulkFor = (rows: FilingRow[], picked: FilingRow[]): BulkAction[] => [
    ...(mayRemind ? [{ key: 'remind', label: 'Remind', icon: BellRing, disabled: reminding, onClick: () => void remindRows(rows) }] : []),
    ...(mayRemind
      ? [{ key: 'filed', label: 'Mark filed', icon: CircleCheck, disabled: filing, onClick: () => markFiledRows(rows) }]
      : []),
    {
      key: 'export',
      label: 'Export',
      icon: Download,
      render: () => (
        <FilingsExportMenu onPick={(format) => runExport(format, picked, `selected-${picked.length}`)}>
          <button type="button" className={BULK_BUTTON} aria-label={`Export ${picked.length} selected`}>
            <Download className="h-[15px] w-[15px]" strokeWidth={1.6} aria-hidden />
            <span className="max-sm:sr-only" aria-hidden>
              Export
            </span>
          </button>
        </FilingsExportMenu>
      ),
    },
  ];

  // The period controls of the page head (prototype Filings head).
  const controls = (
    <div className="flex flex-wrap items-center gap-2">
      {tab === 'dashboard' ? (
        <span className="inline-flex gap-1.5">
          {/* The Dashboard steps through financial years; its panels have their own From / To. */}
          <Button size="icon" variant="outline" onClick={() => setParams({ fy: String(fyStartYear - 1), period: null, range: null, from: null, to: null })} aria-label="Previous year">
            <ChevronLeft aria-hidden />
          </Button>
          <Button
            size="icon"
            variant="outline"
            disabled={fyStartYear >= currentFy.startYear + 2}
            onClick={() => setParams({ fy: String(fyStartYear + 1), period: null, range: null, from: null, to: null })}
            aria-label="Next year"
          >
            <ChevronRight aria-hidden />
          </Button>
          <span className="self-center px-1 text-[14px] font-semibold tabular-nums text-ink">{fyLabel}</span>
        </span>
      ) : (
        <DateRangeMenu
          value={range}
          today={todayIso}
          onChange={pickRange}
          onStep={(dir) => pickRange(shiftDateRange(range, dir, todayIso))}
          canNext={nextRange.to <= lastDay}
          disabled={!!tile}
        />
      )}
      <FilingsExportMenu
        onPick={(format) =>
          tab === 'dashboard'
            ? runExport(format, dashRows, String(fyStartYear), [picked ? `Client: ${picked.companyName}` : ''].filter(Boolean), {
                ranges: dashRanges.ranges,
                otherYears: dashRanges.otherYears,
              })
            : runExport(format, exportRows, tile || rangeFileKey(range))
        }
      >
        <Button variant="outline" disabled={(tab === 'dashboard' ? dashRows.length : exportRows.length) === 0 || exporting || (tab === 'dashboard' && dashRanges.loadingYears)}>
          <Download aria-hidden />
          Export
          <ChevronDown aria-hidden />
        </Button>
      </FilingsExportMenu>
      <Button variant="outline" asChild>
        <Link href={`${basePath}/calendar${calendarQuery}`}>
          <CalendarDays aria-hidden />
          Calendar
        </Link>
      </Button>
      {/* X-23: the activity master edit screen, for admin and super admin. */}
      {scope.audience === 'staff' && isFirmWideAdmin(user?.role) ? (
        <Button variant="outline" asChild>
          <Link href={`${basePath}/activities`}>
            <ListChecks aria-hidden />
            Activities
          </Link>
        </Button>
      ) : null}
    </div>
  );

  /* ---------- Client rows under a band ---------- */

  const actionCol: GridColumn<FilingRow> = {
    key: 'action',
    label: '',
    width: 104,
    align: 'right',
    className: 'hidden md:table-cell',
    render: (row) => (
      <span className="inline-flex items-center justify-end gap-1.5">
        <PortalLink area={row.compliance} />
        <FilingAction row={row} now={now} href={recordHref(row)} />
      </span>
    ),
  };
  const statusCol: GridColumn<FilingRow> = { key: 'status', label: 'Status', width: 128, render: (row) => <StatusCell filing word={boardWord(row, details.get(row.id), now)} dueIso={row.dueDate} now={now} /> };
  const noteCol: GridColumn<FilingRow> = {
    key: 'note',
    label: 'Note',
    width: 160,
    className: 'hidden md:table-cell',
    render: (row) => {
      const note = noteFor(row, details.get(row.id), now);
      const st = filingStatus(row, now);
      return note ? (
        <span className={cn('block max-w-[150px] truncate', st === 'overdue' ? 'font-medium text-danger' : st === 'due-soon' ? 'text-warning' : 'text-ink-2')} title={note}>
          {note}
        </span>
      ) : (
        <span className="text-ink-faint">—</span>
      );
    },
  };
  const leadCol: GridColumn<FilingRow> = {
    key: 'lead',
    label: 'Lead',
    width: 160,
    className: 'hidden md:table-cell',
    render: (row) => {
      const name = leadName(row);
      return name ? (
        <span className="inline-flex min-w-0 max-w-[150px] items-center gap-2">
          <span className="grid h-6 w-6 flex-none place-items-center rounded-full bg-brand-soft text-[11px] font-medium text-brand-text" aria-hidden>
            {initialsOf(name)}
          </span>
          <span className="min-w-0 truncate">{name}</span>
        </span>
      ) : (
        <span className="text-ink-faint">—</span>
      );
    },
  };
  const filingCols: GridColumn<FilingRow>[] = [
    {
      key: 'client',
      label: 'Filing · client',
      render: (row) => (
        <span className="flex min-w-0 items-center gap-2.5 md:pl-[56px]">
          <ClientTile id={row.engagementId} name={row.companyName} />
          <span className="min-w-0 truncate font-medium text-ink">{row.companyName}</span>
        </span>
      ),
    },
    ...(showLead ? [leadCol] : []),
    noteCol,
    statusCol,
    actionCol,
  ];
  const clientCols: GridColumn<FilingRow>[] = [
    {
      key: 'filing',
      label: 'Client · filing',
      render: (row) => (
        <span className="block min-w-0 md:pl-[42px]">
          <b className="block truncate text-[14px] font-medium text-ink">{row.particular}</b>
          <span className="block truncate text-[12.5px] text-ink-muted">
            {[row.periodLabel, `due ${plainDate(row.dueDate, now)}`].filter(Boolean).join(' · ')}
          </span>
        </span>
      ),
    },
    { key: 'area', label: 'Act', width: 124, className: 'hidden md:table-cell', render: (row) => <AreaPill area={areaLabel(row.compliance)} /> },
    noteCol,
    statusCol,
    actionCol,
  ];

  // P21: one client in view means one row per filing (date tile, name, area, lead, status, action); no band, no filed bar.
  const singleClient = tab === 'filing' && (!!sole || companyId !== ALL_COMPANIES);
  const flatCols: GridColumn<FilingRow>[] = [
    {
      key: 'filing',
      label: 'Filing',
      render: (row) => (
        <span className="flex min-w-0 items-center gap-3">
          <DateTile iso={row.dueDate} status={filingStatus(row, now)} accent />
          <span className="min-w-0">
            <b className="block truncate text-[14px] font-medium text-ink">{row.particular}</b>
            <span className="block truncate text-[12.5px] text-ink-muted">
              {[row.periodLabel, `due ${plainDate(row.dueDate, now)}`].filter(Boolean).join(' · ')}
            </span>
          </span>
        </span>
      ),
    },
    { key: 'area', label: 'Act', width: 124, className: 'hidden md:table-cell', render: (row) => <AreaPill area={areaLabel(row.compliance)} /> },
    ...(showLead ? [leadCol] : []),
    statusCol,
    actionCol,
  ];
  const flatGroups: GridGroup<FilingRow>[] = [
    { id: 'all', label: 'Filings', rows: [...shownRows].sort((a, b) => a.dueDate.localeCompare(b.dueDate)) },
  ];

  const filingGroups: GridGroup<FilingRow>[] = byFiling.map((g: BoardGroup) => ({
    id: g.key,
    label: g.label,
    rows: g.rows,
    head: (
      <FilingBand
        iso={g.first.dueDate}
        status={g.status}
        name={<Term>{g.first.particular}</Term>}
        sub={[g.first.periodLabel, `due ${plainDate(g.first.dueDate, now)}`].filter(Boolean).join(' · ')}
        area={areaLabel(g.first.compliance)}
        filed={g.filed}
        total={g.total}
      />
    ),
  }));
  const clientGroups: GridGroup<FilingRow>[] = byClient.map((g: BoardGroup) => {
    const name = leadName(g.first);
    return {
      id: g.key,
      label: g.label,
      rows: g.rows,
      head: (
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3.5 gap-y-2">
          <ClientTile id={g.first.engagementId} name={g.label} size={30} />
          <span className="flex min-w-0 flex-[1_1_200px] flex-col gap-0.5">
            <span className="truncate text-[14.5px] font-medium text-ink">{g.label}</span>
            {name ? <span className="text-[12.5px] text-ink-muted">Lead {name}</span> : null}
          </span>
          <FiledBar filed={g.filed} total={g.total} />
        </span>
      ),
    };
  });
  const groupCount = (groups: BoardGroup[]) => groups.filter((g) => g.rows.length > 0).length;

  const chips: FilterRowChip[] = [
    {
      key: 'area',
      set: !!regulator,
      node: (
        <FilterChip
          label="Act"
          value={regulator}
          options={REGULATORS.map((r) => ({ value: r.key, label: r.label }))}
          onChange={(v) => setParams({ area: v || null })}
        />
      ),
    },
    ...(matrixTab
      ? []
      : [
          {
            key: 'status',
            set: !!status,
            node: <FilterChip label="Status" value={status} options={BOARD_STATUS_OPTIONS} onChange={(v) => setParams({ status: v || null })} />,
          },
        ]),
    ...(leadChip && leadOptions.length > 0
      ? [
          {
            key: 'lead',
            set: !!lead,
            node: <FilterChip label="Lead" value={lead} options={leadOptions} onChange={(v) => setParams({ lead: v || null })} />,
          },
        ]
      : []),
    ...(sole
      ? []
      : [
          {
            key: 'client',
            set: companySet,
            node: (
              <FilterChip
                label="Client"
                value={companySet ? companyId : ''}
                options={engagements.map((e) => ({ value: e.id, label: e.companyName }))}
                onChange={(v) => setParams({ company: v || null })}
              />
            ),
          },
        ]),
  ];

  const listRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  useListKeys(listRef, searchRef);

  const matrixSwitch = mayMatrix && tab === 'all' ? (
    <SpectrumTabs
      label="Register layout"
      items={[
        { key: 'list', label: 'List' },
        { key: 'matrix', label: 'Matrix' },
      ]}
      value={useMatrix ? 'matrix' : 'list'}
      onChange={(v) => setParams({ matrix: v === 'matrix' ? '1' : null, view: null })}
    />
  ) : null;

  const loadingCard = (
    <HeadCard title={listTitle} meta={periodMeta}>
      <div className="p-4" aria-busy="true" aria-label="Loading filings">
        <SkeletonRows rows={6} />
      </div>
    </HeadCard>
  );
  const errorCard = (
    <HeadCard title={listTitle} meta={periodMeta}>
      <p className="px-4 py-6 text-center text-[13px] text-ink-muted">Could not load the register. Try again in a moment.</p>
    </HeadCard>
  );

  let list: ReactNode;
  if (matrixTab && !query_.isError)
    list = (
      <ComplianceMatrix rows={complianceMatrixRows} now={now} hrefOf={recordHref} personId={user?.id} loading={query_.isPending} />
    );
  else if (query_.isPending || otherYearRows.pending) list = loadingCard;
  else if (query_.isError) list = errorCard;
  else if (tab === 'filing' || tab === 'client')
    list = (
      <GroupedGrid
        title={listTitle}
        meta={periodMeta}
        columns={singleClient ? flatCols : tab === 'filing' ? filingCols : clientCols}
        groups={singleClient ? flatGroups : tab === 'filing' ? filingGroups : clientGroups}
        flat={singleClient}
        openKey={`filings:${tab}`}
        rowKey={(row) => row.id}
        rowHref={recordHref}
        pageSize={60}
        empty={anyFilter ? 'No filings match' : EMPTY_REGISTER}
        footer={<KeyHint />}
      />
    );
  else
    list = (
      <HeadCard title={listTitle} count={exportRows.length} meta={periodMeta} right={matrixSwitch}>
        {useMatrix && matrixKind === 'annual' ? (
          <PeriodMatrix
            rows={matrixRows}
            now={now}
            perCompany={columnsMode.company}
            columns={months.map((month) => ({
              key: month.key,
              label: month.shortLabel,
              emphasis: month.key === nowMonthKey,
            }))}
            periodOf={(row) => monthKeyOf(row.dueDate)}
          />
        ) : useMatrix && matrixKind === 'quarterly' ? (
          <PeriodMatrix
            rows={matrixRows}
            now={now}
            perCompany={columnsMode.company}
            showFiledRow
            columns={quarters.map((quarter) => ({
              key: quarter.key,
              label: quarter.label,
              sublabel: quarter.rangeLabel,
              emphasis: quarter.key === quarterForMonthKey(nowMonthKey, fyStartYear)?.key,
            }))}
            periodOf={(row) => {
              const key = monthKeyOf(row.dueDate);
              return key ? (quarterForMonthKey(key, fyStartYear)?.key ?? null) : null;
            }}
          />
        ) : (
          <RegisterTable
            rows={shownRows}
            now={now}
            basePath={basePath}
            details={details}
            tasks={taskById}
            recordHref={recordHref}
            numbered={matrixKind === 'annual' && !tile}
            mode={columnsMode}
            bulkActions={bulkActions}
            onClearFilters={anyFilter ? clearAll : undefined}
          />
        )}
      </HeadCard>
    );

  const donutTotal = CHART_STATUSES.reduce((n, s) => n + counts[s], 0);

  return (
    <PageTransition>
      <SEO
        title="Filings — VCFO Suite"
        description="The statutory filing register: monthly, quarterly and annual compliance sheets."
        path={`${basePath}/filings`}
      />

      <div className="grid grid-cols-[minmax(0,1fr)] gap-5">
        {/* No page head: the view tabs and the period controls share one row; the period sits
            beside the list title below. */}
        <h1 className="sr-only">Filings</h1>
        <div className="flex flex-wrap items-end gap-x-4 gap-y-2 border-b-1.5 border-line">
          <SpectrumTabs
            variant="underline"
            label="Filings view"
            className="border-b-0"
            items={[
              { key: 'dashboard', label: 'Dashboard' },
              { key: 'filing', label: 'By filing', count: query_.isPending ? undefined : groupCount(byFiling) },
              { key: 'client', label: 'By client', count: query_.isPending ? undefined : groupCount(byClient) },
              { key: 'all', label: 'All filings', count: query_.isPending ? undefined : exportRows.length },
              ...(scope.audience === 'staff' ? [{ key: 'matrix', label: 'Matrix' }] : []),
            ]}
            value={tab}
            onChange={(next) =>
              setParams(
                next === 'matrix'
                  ? { tab: next, fy: null, period: null, kpi: null, status: null, view: null }
                  : next === 'dashboard'
                    ? // The Dashboard opens on the year the range ends in.
                      { tab: null, fy: fyStartYear === currentFy.startYear ? null : String(fyStartYear) }
                    : { tab: next },
              )
            }
          />
          {matrixTab ? null : <div className="mb-1.5 ml-auto">{controls}</div>}
        </div>

        {tab === 'dashboard' ? (
          <FilingsDashboard
            rows={dashReportRows}
            fyLabel={fyLabel}
            today={todayIST(now)}
            loading={query_.isPending}
            ranges={dashRanges.ranges}
            onRangesChange={dashRanges.setRanges}
            otherYears={dashRanges.otherYears}
          />
        ) : (
        <>
        {matrixTab ? null : <FilterStrip items={strip} value={tile} onChange={(k) => setParams({ kpi: k || null })} />}

        {pickedPreIncorporation ? (
          <PreIncorporationNotice
            scope={{ audience: scope.audience, companyName: pickedPreIncorporation.companyName }}
          />
        ) : null}

        {/* The rail is narrower than the default 360 px, so the grouped grid keeps its five columns at 1440. */}
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
          <div className="grid min-w-0 gap-3.5">
            <div className="flex flex-wrap items-center gap-2">
              {matrixTab ? null : (
                <CatFilterTabs value={cat} onChange={(c) => setParams({ cat: c === 'all' ? null : c })} stat={catStat} ns={catTasks} />
              )}
              <span className="relative w-full sm:w-[260px]">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" strokeWidth={1.6} aria-hidden />
                <Input
                  ref={searchRef}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search filings or clients"
                  aria-label="Search filings or clients"
                  className="h-9 pl-9"
                />
              </span>
              <FilterChipRow chips={chips} onClear={anyFilter ? clearAll : undefined} />
            </div>
            <div ref={listRef} className="min-w-0">
              {list}
            </div>
          </div>

          <div className="grid min-w-0 gap-5">
            <DashSection
              title="On time vs late"
              headIcon={{ icon: ShieldCheck, tone: 'green' }}
              meta={onTimePct === null ? undefined : `${onTimePct}% on time`}
              loading={history.isPending}
              loadingVariant="block"
            >
              {onTimeFiled ? (
                <OnTimeColumns data={onTime} />
              ) : (
                <p className="text-[13px] text-ink-faint">No filing recorded in the last {ON_TIME_MONTHS} months</p>
              )}
            </DashSection>
            <DashSection title="By act" loading={query_.isPending}>
              <div className="grid gap-1">
                {regulators.map((r) => {
                  const pct = r.total ? Math.round((r.filed / r.total) * 100) : 0;
                  const on = regulator === r.key;
                  return (
                    <button
                      key={r.key}
                      type="button"
                      onClick={() => setParams({ area: on ? null : r.key })}
                      aria-pressed={on}
                      aria-label={`${r.label}: ${r.filed} of ${r.total} filed. Filter by ${r.label}`}
                      className={cn(
                        '-mx-1.5 flex items-center gap-2.5 rounded-sm px-1.5 py-1 text-left hover:bg-surface-sunken',
                        on && 'bg-brand-soft',
                      )}
                    >
                      <Swatch className={areaSwatch(r.label)} />
                      <span className="flex-1 text-[13.5px] text-ink">{r.label}</span>
                      <span className={cn('text-[13px] tabular-nums', r.total ? 'text-ink-muted' : 'text-ink-faint')}>
                        {r.filed} / {r.total}
                      </span>
                      <span className="relative h-1.5 w-[90px] flex-none overflow-hidden rounded-bar bg-surface-sunken" aria-hidden>
                        <i className={cn('absolute inset-y-0 left-0 rounded-bar', areaSwatch(r.label))} style={{ width: `${pct}%` }} />
                      </span>
                    </button>
                  );
                })}
                {cat !== 'statutory' ? (
                  // Non-statutory work has no regulator; its row shows beside the six (F-3).
                  <span className="-mx-1.5 flex items-center gap-2.5 px-1.5 py-1" aria-label={`Internal: ${internalRows.length} done`}>
                    <i className="h-2 w-2 flex-none rounded-[2px] border-[1.5px] border-ink-2" aria-hidden />
                    <span className="flex-1 text-[13.5px] text-ink">Internal</span>
                    <span className="text-[13px] tabular-nums text-ink-muted">
                      {internalRows.length} / {internalRows.length}
                    </span>
                    <span className="relative h-1.5 w-[90px] flex-none overflow-hidden rounded-bar bg-surface-sunken" aria-hidden>
                      {internalRows.length ? <i className="absolute inset-y-0 left-0 w-full rounded-bar bg-ink-2" /> : null}
                    </span>
                  </span>
                ) : null}
              </div>
            </DashSection>
            <DashSection title="Filings by status" loading={query_.isPending}>
              <div className="flex items-center gap-4">
                <DashDonut
                  size={84}
                  centerLabel={donutTotal}
                  centerCaption="filings"
                  segments={
                    donutTotal
                      ? CHART_STATUSES.map((s) => ({ n: counts[s], color: STATUS_STROKE[s] }))
                      : [{ n: 1, color: 'oklch(var(--line-soft))' }]
                  }
                />
                <ul className="grid min-w-0 flex-1 grid-cols-1 gap-1.5">
                  {CHART_STATUSES.map((s) => (
                    <li key={s} className="flex items-center gap-2 text-[12.5px] font-medium text-ink-2">
                      <Swatch className={STATUS_FILL[s]} />
                      <span className="flex-1">{s === 'filed' ? (cat === 'all' ? 'Filed or done' : cat === 'statutory' ? 'Filed' : 'Done') : s === 'upcoming' ? 'Upcoming' : FILING_WORD[s]}</span>
                      <b className="font-medium tabular-nums text-ink">{counts[s]}</b>
                    </li>
                  ))}
                </ul>
              </div>
            </DashSection>
          </div>
        </div>
        </>
        )}
      </div>
      <PdfPreviewModal
        open={preview !== null}
        onOpenChange={(open) => (!open ? setPreview(null) : undefined)}
        title="Filing Status Report"
        chips={preview?.chips}
        load={() => fetchFilingsExport(preview!.request)}
      />
      <Modal
        open={fileAsk !== null}
        onOpenChange={(open) => (!open ? setFileAsk(null) : undefined)}
        size="sm"
        title={fileAsk && fileAsk.length === 1 ? `Mark filed · ${fileAsk[0]!.particular}` : `Mark ${fileAsk?.length ?? 0} filings filed`}
        description="Choose the date the filing was made."
        footer={
          <>
            <SubmitBlockNote id="filings-mark-filed-why" blocker={markFiledBlocker} className="mr-auto" />
            <Button variant="ghost" onClick={() => setFileAsk(null)}>
              Cancel
            </Button>
            <Button
              onClick={() => void confirmMarkFiled()}
              disabled={Boolean(markFiledBlocker) || filing}
              aria-describedby={markFiledBlocker ? 'filings-mark-filed-why' : undefined}
            >
              Mark filed
            </Button>
          </>
        }
      >
        <label htmlFor="filings-mark-filed-on" className="flex flex-col gap-1 text-[13px] font-medium text-ink">
          Filed on
          <Input id="filings-mark-filed-on" type="date" value={filedOnDraft} max={todayIST()} onChange={(e) => setFiledOnDraft(e.target.value)} />
        </label>
        <p className="mt-2 text-[12.5px] text-ink-muted">The date cannot be later than today.</p>
      </Modal>
    </PageTransition>
  );
}

/**
 * The row action of a client row: "File now" on a filing that is late, due soon
 * or in progress, nothing otherwise (the whole row already opens the record). It
 * opens the filing's record (the obligation page for that client), where the
 * window, proofs and ARN are set. A late row gets the blurple main button.
 */
function FilingAction({ row, now, href }: { row: FilingRow; now: Date; href: string }) {
  const st = filingStatus(row, now);
  if (st === 'filed' || st === 'upcoming') return null;
  return (
    <Button size="sm" variant={st === 'overdue' ? 'default' : 'outline'} className="h-[30px]" asChild>
      <Link href={href} aria-label={`File now: ${row.particular}${row.periodLabel ? ` ${row.periodLabel}` : ''}, ${row.companyName}`}>
        File now
      </Link>
    </Button>
  );
}

// ---------------------------------------------------------------------------
// Register grid
// ---------------------------------------------------------------------------

const EMPTY_REGISTER = 'No filings in this period';

function RegisterTable({
  rows,
  now,
  basePath,
  details,
  tasks,
  recordHref,
  numbered,
  mode = ONE_COMPANY,
  bulkActions,
  onClearFilters,
}: {
  rows: FilingRow[];
  now: Date;
  basePath: string;
  /** The side-table facts (ARN, proofs) keyed by filing id. */
  details: Map<string, PortalFiling>;
  /** Done tasks by id (F-2): their rows show the deliverable instead of the window and proof. */
  tasks?: Map<string, TaskRowDto>;
  recordHref?: (row: FilingRow) => string;
  numbered?: boolean;
  mode?: RegisterColumnsMode;
  /** E-01: row selection and the bulk bar. */
  bulkActions?: (picked: FilingRow[]) => BulkAction[];
  onClearFilters?: () => void;
}) {
  const mayWrite = useMayWriteFilings();
  const ordered = useMemo(() => sortByDueDate(rows), [rows]);
  const slNo = new Map(ordered.map((row, index) => [row.id, index + 1]));

  const columns: EFilingColumn<FilingRow>[] = [];
  if (numbered) {
    columns.push({ key: 'sl', header: 'No.', width: '52px', render: (row) => <span className="tabular-nums text-ink-muted">{slNo.get(row.id)}</span> });
  }
  columns.push(
    {
      key: 'due',
      header: 'Due',
      width: '68px',
      render: (row) => (
        <Link href={`${basePath}/calendar?date=${row.dueDate}`} aria-label={`Open ${plainDate(row.dueDate, now)} in the calendar`} className="inline-flex py-1">
          <DateTile iso={row.dueDate} status={filingStatus(row, now)} />
        </Link>
      ),
    },
    { key: 'area', header: 'Act', width: '124px', render: (row) => <AreaPill area={areaLabel(row.compliance)} /> },
    {
      key: 'filing',
      header: 'Filing',
      width: '30%',
      render: (row) => (
        <span className="block min-w-0" data-ask-focus={row.id}>
          {taskIdOfRow(row) ? (
            <span className="flex min-w-0 items-center gap-1">
              {recordHref ? (
                <Link href={recordHref(row)} className="truncate text-[14px] font-medium text-ink hover:text-brand-text">
                  {row.particular}
                </Link>
              ) : (
                <span className="truncate text-[14px] font-medium text-ink">{row.particular}</span>
              )}
            </span>
          ) : (
            <span className="flex min-w-0 items-center gap-1">
              <GlossaryText text={row.particular} className="truncate text-[14px] font-medium text-ink" />
              <WhatsThisButton compact kind="compliance" refId={row.obligationId} label={row.particular} />
            </span>
          )}
          <span className="block truncate text-[12.5px] text-ink-muted">
            {[row.periodLabel, row.authority].filter(Boolean).join(' · ')}
          </span>
        </span>
      ),
    },
  );
  if (mode.company) {
    columns.push({ key: 'company', header: 'Client', width: '16%', render: (row) => <span className="text-ink">{row.companyName}</span> });
  }
  columns.push(
    { key: 'frequency', header: 'Frequency', width: '108px', render: (row) => <span className="capitalize">{row.frequency}</span> },
    {
      key: 'filed',
      header: 'Filed on',
      width: '104px',
      render: (row) => {
        const status = filingStatus(row, now);
        return (
          <span className={status === 'overdue' ? 'font-medium text-danger' : row.filedOn ? 'text-ink' : 'text-ink-muted'}>
            {status === 'overdue' && !row.filedOn ? 'Not filed' : plainDate(row.filedOn, now)}
          </span>
        );
      },
    },
    {
      key: 'window',
      header: 'Window',
      width: '176px',
      render: (row) =>
        taskIdOfRow(row) ? (
          <span className="text-[13px] text-ink-muted">
            {plainDate(row.windowFrom, now)} to {plainDate(row.windowTo, now)}
          </span>
        ) : (
          <FilingWindowCell row={row} mayWrite={mayWrite} />
        ),
    },
    { key: 'status', header: 'Status', width: '128px', render: (row) => <StatusCell filing word={boardWord(row, details.get(row.id), now)} dueIso={row.dueDate} now={now} /> },
    {
      key: 'proof',
      header: 'Proof',
      width: '120px',
      align: 'right',
      render: (row) => {
        const taskId = taskIdOfRow(row);
        if (!taskId) return <FilingProofCell row={row} detail={details.get(row.id)} mayWrite={mayWrite} now={now} />;
        return <TaskDeliverable taskId={taskId} file={tasks?.get(taskId)?.deliverable ?? null} />;
      },
    },
  );

  return (
    <EFilingGrid
      caption="Filings"
      columns={columns}
      rows={ordered}
      rowKey={(row) => row.id}
      pageSize={25}
      minWidth={mode.company ? 1160 : 1020}
      empty={EMPTY_REGISTER}
      selectable={!!bulkActions}
      bulkActions={bulkActions}
      bulkNoun={['filing', 'filings']}
      onClearFilters={onClearFilters}
    />
  );
}

/** F-2: the file a done task delivers, opened through its short-lived link. */
function TaskDeliverable({ taskId, file }: { taskId: string; file: { id: string; fileName: string } | null }) {
  if (!file) return <span className="text-ink-faint">—</span>;
  return (
    <button
      type="button"
      title={file.fileName}
      aria-label={`Open ${file.fileName}`}
      onClick={() => void openTaskAttachment(taskId, file.id).catch((e: unknown) => toastError('Could not open the file', errorMessage(e)))}
      className="inline-flex max-w-full items-center gap-1.5 rounded-md hover:text-brand-text"
    >
      <FileBadge type={fileType(file.fileName)} />
    </button>
  );
}

// ---------------------------------------------------------------------------
// The deck matrix — rows = compliance, columns = period
// ---------------------------------------------------------------------------

function PeriodMatrix({
  rows,
  now,
  perCompany,
  columns,
  periodOf,
  showFiledRow = false,
}: {
  rows: FilingRow[];
  now: Date;
  perCompany: boolean;
  columns: { key: string; label: string; sublabel?: string; emphasis?: boolean }[];
  periodOf: (row: FilingRow) => string | null;
  /** Quarterly deck splits each row into Due date / Filing date sub-rows. */
  showFiledRow?: boolean;
}) {
  const matrix = buildMatrix(rows, columns.map((c) => c.key), periodOf, now, { perCompany });

  if (matrix.length === 0) {
    return <p className="px-4 py-6 text-center text-[13px] text-ink-muted">{EMPTY_REGISTER}</p>;
  }

  return (
    <div className="overflow-x-auto">
      <table className="grid-table min-w-[44rem]">
        <thead>
          <tr>
            <th scope="col">Compliance</th>
            {columns.map((column) => (
              <th key={column.key} scope="col" className={cn('!text-center', column.emphasis && '!text-brand-text')}>
                {column.label}
                {column.sublabel ? (
                  <span className="block text-[10px] font-medium normal-case tracking-normal text-ink-faint">{column.sublabel}</span>
                ) : null}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {matrix.map((row) => (
            <tr key={row.key}>
              <th scope="row" className="!h-auto !border-b-line-soft !py-2.5 !text-[14px] !font-medium !normal-case !tracking-normal !text-ink">
                <span className="block">{row.particular}</span>
                <span className="mt-0.5 block text-[12px] font-normal text-ink-muted">
                  {row.companyName ? `${row.companyName} · ` : ''}
                  {areaLabel(row.compliance)}
                </span>
              </th>
              {row.cells.map((cell, index) => (
                <td key={columns[index]?.key ?? index} className={cn('!h-auto py-2.5 text-center', columns[index]?.emphasis && 'bg-brand-soft/40')}>
                  {cell.status ? (
                    <span className="flex flex-col items-center gap-1">
                      <span className="text-[12px] tabular-nums text-ink">{plainDate(cell.dueDate, now)}</span>
                      {showFiledRow ? (
                        <span className={cn('text-[12px] tabular-nums', cell.filedOn ? 'text-positive' : 'text-ink-muted')}>
                          {cell.filedOn ? plainDate(cell.filedOn, now) : '—'}
                        </span>
                      ) : (
                        <CompactChip word={FILING_WORD[cell.status]} />
                      )}
                    </span>
                  ) : (
                    <span className="text-ink-faint">—</span>
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
