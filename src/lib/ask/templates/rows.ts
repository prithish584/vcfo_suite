import type { BlockOf, BlockTone } from '@/data/ask/blocks';
import { askProjectPath, resolveHref } from '@/lib/ask/resolve-href';
import { clip, compactObject, displayDay, type StepState, type TemplateContext, type ToolResultRecord } from './define';
import { OPS_ROW_ADAPTERS } from './from-connectors-ops';
import { OUTLOOK_ROW_ADAPTERS } from './from-connectors-outlook-rows';

/**
 * Tool rows. Each read tool returns its own row shape; an adapter here turns one result into
 * display rows that every record-like template can draw. This is the only place that knows the
 * shape of a tool result, so a template never reads a raw tool object.
 */

export interface ToolRow {
  /** Ids the model may send for this row: `tool#n`, the engagement id, `engagementId:stepId`. */
  keys: string[];
  title: string;
  sub?: string;
  status?: string;
  tone?: BlockTone;
  /** A calendar day for display ("20 Oct 2026"), read from the tool's own date. */
  date?: string;
  href?: string;
  /** The kind of approval or of file. */
  kind?: string;
  /** Where a checklist row stands. */
  state?: StepState;
  note?: string;
}

export interface ToolRows {
  tool: string;
  /** A short heading for a card that shows every row of this tool. */
  title: string;
  rows: ToolRow[];
  /** How many rows matched in all; the tool hands over only the first few. */
  total: number;
}

type LinkContext = Pick<TemplateContext, 'shell' | 'linkBase'>;
type Raw = Record<string, unknown>;

const isObject = (value: unknown): value is Raw => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : '');
const count = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);

export { displayDay };

/** "not-started" as "Not started". */
function words(value: unknown): string | undefined {
  const raw = text(value).replace(/[-_]+/g, ' ');
  return raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : undefined;
}

const joined = (parts: ReadonlyArray<string | undefined>) => parts.filter(Boolean).join(' · ') || undefined;
const days = (n: number) => `${n} day${n === 1 ? '' : 's'}`;

function safeHref(build: () => string): string | undefined {
  try {
    const href = build();
    return href.startsWith('/app/') && href.length <= 300 ? href : undefined;
  } catch {
    return undefined;
  }
}

/** The project page for this person. A client block carries no project link: those pages are staff pages. */
export function projectHref(ctx: LinkContext, engagementId: unknown): string | undefined {
  const key = text(engagementId);
  const base = ctx.linkBase;
  if (!key || !base || ctx.shell === 'client') return undefined;
  return safeHref(() => askProjectPath(key, base));
}

function stepHref(ctx: LinkContext, engagementId: unknown, stepId: unknown): string | undefined {
  const key = text(engagementId);
  const step = text(stepId);
  const base = ctx.linkBase;
  if (!key || !step || !base || ctx.shell === 'client') return undefined;
  return safeHref(() => resolveHref({ to: 'projectStep', engagementId: key, stepId: step }, base));
}

/** The `{ count, top }` a list tool returns, or a bare array. */
function listOf(result: unknown): { rows: Raw[]; total: number } | null {
  if (Array.isArray(result)) return { rows: result.filter(isObject), total: result.length };
  if (!isObject(result) || !Array.isArray(result.top)) return null;
  const rows = result.top.filter(isObject);
  return { rows, total: count(result.count) ?? rows.length };
}

function engagementKeys(row: Raw): string[] {
  const engagementId = text(row.engagementId);
  const stepId = text(row.stepId);
  if (!engagementId) return [];
  return stepId ? [`${engagementId}:${stepId}`, engagementId] : [engagementId];
}

const APPROVAL_KIND: Record<string, string> = {
  send_to_client: 'Send to client',
  board_resolution: 'Board resolution',
  lead_request: 'Lead request',
  client_submit: 'Client submit',
};

const MY_DAY_TONE: Record<string, BlockTone> = {
  Overdue: 'bad',
  'Due today': 'warn',
  Approval: 'warn',
  Expiring: 'warn',
  'Client reply': 'prog',
  'Request list': 'idle',
  Task: 'idle',
};

const FILING_STATUS: Record<string, { label: string; tone: BlockTone }> = {
  overdue: { label: 'Overdue', tone: 'bad' },
  'due-soon': { label: 'Due soon', tone: 'warn' },
  upcoming: { label: 'Upcoming', tone: 'idle' },
  filed: { label: 'Filed', tone: 'ok' },
};

const PHASE_STATE: Record<string, StepState> = { done: 'done', current: 'now', upcoming: 'next' };

function taskTone(status: string): BlockTone {
  if (status === 'overdue') return 'bad';
  if (status === 'in-progress') return 'prog';
  if (status.startsWith('awaiting')) return 'warn';
  return 'idle';
}

type Adapter = (result: unknown, ctx: LinkContext) => { title: string; rows: Array<Omit<ToolRow, 'keys'> & { keys?: string[] }>; total: number } | null;

/** A list tool: its heading and how one raw row becomes a display row. */
function listAdapter(title: string, toRow: (row: Raw, ctx: LinkContext) => (Omit<ToolRow, 'keys'> & { keys?: string[] }) | null): Adapter {
  return (result, ctx) => {
    const list = listOf(result);
    if (!list) return null;
    const rows = list.rows.flatMap((row) => {
      const built = toRow(row, ctx);
      return built && built.title ? [{ ...built, keys: [...(built.keys ?? []), ...engagementKeys(row)] }] : [];
    });
    return { title, rows, total: list.total };
  };
}

const ADAPTERS: Record<string, Adapter> = {
  listWaitingOnClient: listAdapter('Waiting on the client', (row, ctx) => {
    const waited = count(row.daysWaiting);
    return {
      title: text(row.company),
      sub: text(row.stepTitle) || undefined,
      status: waited !== null ? `Waiting ${days(waited)}` : 'Waiting on client',
      tone: waited !== null && waited > 7 ? 'bad' : 'warn',
      href: stepHref(ctx, row.engagementId, row.stepId),
    };
  }),
  listOverdueAndDueSoon: listAdapter('Overdue and due soon', (row, ctx) => ({
    title: text(row.item),
    sub: text(row.company) || undefined,
    status: row.overdue === true ? 'Overdue' : 'Due soon',
    tone: row.overdue === true ? 'bad' : 'warn',
    date: displayDay(row.dueDate),
    href: projectHref(ctx, row.engagementId),
  })),
  listPendingApprovals: listAdapter('Pending approvals', (row, ctx) => {
    const waited = count(row.daysWaiting);
    const kind = APPROVAL_KIND[text(row.kind)] ?? words(row.kind) ?? 'Approval';
    return {
      title: text(row.stepTitle),
      sub: joined([text(row.company), waited !== null ? `waiting ${days(waited)}` : undefined]),
      kind,
      status: kind,
      tone: waited !== null && waited > 2 ? 'bad' : 'warn',
      href: stepHref(ctx, row.engagementId, row.stepId),
    };
  }),
  listMySteps: listAdapter('My steps', (row, ctx) => {
    const status = text(row.status);
    return {
      title: text(row.stepTitle),
      sub: text(row.company) || undefined,
      status: words(status),
      tone: taskTone(status),
      href: stepHref(ctx, row.engagementId, row.stepId),
    };
  }),
  listStuck: listAdapter('Stuck projects', (row, ctx) => {
    const steps = [row.overdueSteps, row.clientPendingSteps].flatMap((list) => (Array.isArray(list) ? list.map(text).filter(Boolean) : []));
    const reason = text(row.reason);
    return {
      title: text(row.company),
      sub: steps.join(', ') || undefined,
      status: reason || undefined,
      tone: reason === 'Blocked' ? 'bad' : 'warn',
      href: projectHref(ctx, row.engagementId),
    };
  }),
  listTasks: listAdapter('Open tasks', (row, ctx) => {
    const status = text(row.status);
    return {
      title: text(row.title),
      sub: text(row.company) || undefined,
      status: words(status),
      tone: taskTone(status),
      date: displayDay(row.dueAt),
      href: projectHref(ctx, row.engagementId),
    };
  }),
  listDocumentRequests: listAdapter('Open document requests', (row, ctx) => {
    const uploaded = text(row.status) === 'uploaded';
    const due = displayDay(row.dueAt);
    return {
      title: text(row.label),
      sub: text(row.company) || undefined,
      status: uploaded ? 'To review' : 'Waiting on client',
      tone: uploaded ? 'prog' : 'warn',
      state: uploaded ? 'now' : 'missing',
      note: joined([text(row.company), due ? `due ${due}` : undefined]),
      date: due,
      href: projectHref(ctx, row.engagementId),
    };
  }),
  listBoardMeetings: listAdapter('Meetings', (row, ctx) => ({
    title: text(row.meeting),
    sub: joined([text(row.company), words(row.stage)]),
    status: text(row.status) || undefined,
    tone: 'idle',
    date: displayDay(row.date),
    href: projectHref(ctx, row.engagementId),
  })),
  listLabourRegisters: listAdapter('Labour registers', (row, ctx) => ({
    title: [text(row.state), [displayDay(row.periodFrom), displayDay(row.periodTo)].filter(Boolean).join(' to ')].filter(Boolean).join(' · '),
    sub: text(row.company) || undefined,
    status: words(row.stage),
    tone: 'prog',
    href: projectHref(ctx, row.engagementId),
  })),
  getMyDay: listAdapter('My day', (row, ctx) => {
    const kind = text(row.kind);
    return {
      title: text(row.title),
      sub: joined([text(row.company), text(row.detail)]),
      status: kind || undefined,
      tone: MY_DAY_TONE[kind] ?? 'idle',
      date: displayDay(row.dueOn),
      href: projectHref(ctx, row.engagementId),
    };
  }),
  getUpcomingCompliances: listAdapter('Compliance calendar', (row) => {
    const status = FILING_STATUS[text(row.status)];
    return { title: text(row.name), status: status?.label, tone: status?.tone ?? 'idle', date: displayDay(row.dueDate) };
  }),
  getPhaseProgress: (result) => {
    const phases = Array.isArray(result) ? result : isObject(result) && Array.isArray(result.phases) ? result.phases : null;
    if (!phases) return null;
    const company = isObject(result) ? text(result.company) : '';
    const rows = phases.filter(isObject).map((phase) => {
      const current = isObject(phase.currentStep) ? text(phase.currentStep.title) : '';
      const state = PHASE_STATE[text(phase.state)] ?? 'next';
      return {
        keys: [text(phase.id)].filter(Boolean),
        title: text(phase.name),
        state,
        note: joined([`${count(phase.done) ?? 0} of ${count(phase.total) ?? 0} steps`, current ? `now: ${current}` : undefined]),
        status: state === 'done' ? 'Done' : state === 'now' ? 'Current' : 'Upcoming',
        tone: (state === 'done' ? 'ok' : state === 'now' ? 'prog' : 'idle') as BlockTone,
      };
    });
    return { title: company ? `Phases: ${company}` : 'Phase progress', rows: rows.filter((row) => row.title), total: rows.length };
  },
  listVaultDocuments: (result) => {
    if (!isObject(result) || !Array.isArray(result.files)) return null;
    const rows = result.files.filter(isObject).map((file) => ({
      keys: [text(file.fileName)].filter(Boolean),
      title: text(file.fileName),
      kind: words(file.category),
      sub: text(file.step) || undefined,
      status: words(file.review),
      date: displayDay(file.added),
    }));
    return { title: text(result.company) ? `Files: ${text(result.company)}` : 'Files', rows: rows.filter((row) => row.title), total: count(result.count) ?? rows.length };
  },
  // GSTZen (`tools/connectors/gstzen.ts`). An open notice whose reply date has passed is red.
  listGstNotices: listAdapter('GST notices', (row, ctx) => {
    const state = text(row.state);
    const dueOn = text(row.dueOn);
    const today = new Date().toISOString().slice(0, 10);
    return {
      title: text(row.noticeType) || 'GST notice',
      sub: [text(row.company), text(row.refId), text(row.period)].filter(Boolean).join(' · ') || undefined,
      status: words(state),
      tone: state !== 'open' ? 'ok' : dueOn && dueOn < today ? 'bad' : 'warn',
      date: displayDay(row.dueOn),
      href: projectHref(ctx, row.engagementId),
    };
  }),
  // The receivables, board and Outlook connector lists, so a model-written block can name their rows.
  ...OPS_ROW_ADAPTERS,
  ...OUTLOOK_ROW_ADAPTERS,
};

/** The tools whose result is a list of rows. */
export const ROW_TOOLS: readonly string[] = Object.keys(ADAPTERS);

/** The display rows of one tool result, or null when the tool has no rows or returned an error. */
export function rowsOfTool(record: ToolResultRecord, ctx: LinkContext): ToolRows | null {
  const adapter = ADAPTERS[record.name];
  if (!adapter) return null;
  const built = adapter(record.result, ctx);
  if (!built) return null;
  return {
    tool: record.name,
    title: built.title,
    total: built.total,
    rows: built.rows.map((row, index) => ({ ...row, keys: [`${record.name}#${index + 1}`, ...(row.keys ?? [])] })),
  };
}

/**
 * The rows the given ids name, in the order they were asked for, each row once. An id is a row
 * key or a tool name, which stands for every row that tool returned. An id no tool returned is
 * dropped. `whole` is set when the ids named exactly one whole tool result.
 */
export function findRows(ids: readonly string[], ctx: TemplateContext): { rows: ToolRow[]; whole: ToolRows | null } {
  const lists = ctx.toolResults.flatMap((record) => rowsOfTool(record, ctx) ?? []);
  const seen = new Set<ToolRow>();
  const rows: ToolRow[] = [];
  const wholes: ToolRows[] = [];
  let rowIds = 0;
  for (const raw of ids) {
    const id = raw.trim();
    if (!id) continue;
    // The newest call of a tool is the one the model means by its name.
    const byTool = lists.findLast((list) => list.tool === id);
    if (byTool) wholes.push(byTool);
    else rowIds += 1;
    const found = byTool ? byTool.rows : lists.flatMap((list) => list.rows.filter((row) => row.keys.includes(id)));
    for (const row of found) {
      if (seen.has(row)) continue;
      seen.add(row);
      rows.push(row);
    }
  }
  return { rows, whole: wholes.length === 1 && rowIds === 0 ? wholes[0]! : null };
}

// ---------- Blocks drawn from rows ----------

const MAX_RECORDS = 12;
const MAX_CHECKLIST = 20;
const MAX_SOURCES = 10;

/** "Overdue and due soon (12 of 40)" when the card shows only the first rows. */
function titleWithTotal(title: string | undefined, shown: number, total: number | undefined): string | undefined {
  if (!title) return undefined;
  return clip(total !== undefined && total > shown ? `${title} (${shown} of ${total})` : title, 80);
}

/** One id per card: the project and step when the row has both, otherwise the row's place in its tool result. */
function rowId(row: ToolRow): string | undefined {
  return clip(row.keys.find((key) => key.includes(':') && !key.includes('#')) ?? row.keys[0], 80);
}

export function recordsBlock(rows: readonly ToolRow[], title?: string, total?: number): BlockOf<'records'> | null {
  const items = rows.slice(0, MAX_RECORDS).flatMap((row) => {
    const itemTitle = clip(row.title, 120);
    const id = rowId(row);
    if (!itemTitle || !id) return [];
    return [compactObject({ id, title: itemTitle, sub: clip(row.sub, 160), status: clip(row.status, 32), tone: row.tone, due: clip(row.date, 40), href: row.href })];
  });
  if (items.length === 0) return null;
  return compactObject({ type: 'records' as const, title: clip(title, 80), items, total: total !== undefined && total > items.length ? total : undefined });
}

export function deadlinesBlock(rows: readonly ToolRow[], title?: string, total?: number): BlockOf<'deadlines'> | null {
  const items = rows.slice(0, MAX_RECORDS).flatMap((row) => {
    const label = clip(row.title, 120);
    const date = clip(row.date, 40);
    if (!label || !date) return [];
    return [compactObject({ label, date, tone: row.tone, sub: clip(joined([row.sub, row.status]), 120), href: row.href })];
  });
  if (items.length === 0) return null;
  return compactObject({ type: 'deadlines' as const, title: titleWithTotal(title, items.length, total), items });
}

export function approvalsBlock(rows: readonly ToolRow[]): BlockOf<'approvals'> | null {
  const items = rows.slice(0, MAX_RECORDS).flatMap((row) => {
    const title = clip(row.title, 140);
    const id = rowId(row);
    const kind = clip(row.kind, 32);
    if (!title || !id || !kind) return [];
    return [compactObject({ id, kind, title, sub: clip(row.sub, 160), href: row.href })];
  });
  return items.length > 0 ? { type: 'approvals', items } : null;
}

export function checklistBlock(rows: readonly ToolRow[], title?: string, total?: number): BlockOf<'checklist'> | null {
  const items = rows.slice(0, MAX_CHECKLIST).flatMap((row) => {
    const label = clip(row.title, 140);
    if (!label || !row.state) return [];
    return [compactObject({ label, state: row.state, note: clip(row.note ?? row.sub, 120) })];
  });
  if (items.length === 0) return null;
  return compactObject({ type: 'checklist' as const, title: titleWithTotal(title, items.length, total), items });
}

export function sourcesBlock(rows: readonly ToolRow[]): BlockOf<'sources'> | null {
  const items = rows.slice(0, MAX_SOURCES).flatMap((row) => {
    const name = clip(row.title, 160);
    return name ? [compactObject({ name, kind: clip(row.kind, 24), href: row.href })] : [];
  });
  return items.length > 0 ? { type: 'sources', items } : null;
}

// ---------- Blocks drawn from a single record ----------

/** The firm's four counts, as `getFirmPulse` returns them. */
export function pulseKpis(result: unknown): BlockOf<'kpis'> | null {
  if (!isObject(result)) return null;
  const item = (label: string, value: unknown, alarm: BlockTone | null) => {
    const n = count(value);
    return n === null ? [] : [compactObject({ label, value: n.toLocaleString('en-IN'), tone: alarm && n > 0 ? alarm : undefined })];
  };
  const items = [
    ...item('Active projects', result.activeProjects, null),
    ...item('Waiting on clients', result.waitingOnClients, 'warn'),
    ...item('Pending approvals', result.pendingApprovals, 'warn'),
    ...item('Overdue filings', result.overdueFilings, 'bad'),
  ];
  return items.length > 0 ? { type: 'kpis', items } : null;
}

const HEALTH: Record<string, { label: string; tone: BlockTone }> = {
  'on-track': { label: 'On track', tone: 'ok' },
  'at-risk': { label: 'At risk', tone: 'warn' },
  overdue: { label: 'Overdue', tone: 'bad' },
};

/** One project, as `getProjectSummary` returns it. */
export function projectBrief(result: unknown, ctx: LinkContext): BlockOf<'clientBrief'> | null {
  if (!isObject(result) || 'error' in result) return null;
  const company = clip(result.company, 160);
  if (!company) return null;
  const health = HEALTH[text(result.health)];
  const step = isObject(result.currentStep) ? result.currentStep : null;
  const overdue = count(result.overdueFilings) ?? 0;
  const blocker = text(result.blocker);
  const fact = (label: string, value: unknown) => {
    const shown = clip(value, 120);
    return shown ? [{ label, value: shown }] : [];
  };
  const done = count(result.completedSteps);
  const total = count(result.totalSteps);
  return compactObject({
    type: 'clientBrief' as const,
    company,
    status: health?.label ?? clip(result.stage, 40) ?? 'In progress',
    tone: health?.tone,
    next: clip(step?.title, 200),
    facts: [
      ...fact('Stage', result.stage),
      ...fact('Phase', step?.phase),
      ...(done !== null && total !== null ? fact('Steps done', `${done} of ${total}`) : []),
      ...fact('Overdue filings', overdue),
    ],
    open: openItems(result, blocker, overdue),
    href: projectHref(ctx, result.engagementId),
  });
}

/** The brief's room for open items (`clientBriefBlockSchema.open`). */
const BRIEF_OPEN_MAX = 6;

const stringsOf = (value: unknown): string[] => (Array.isArray(value) ? value.map(text).filter(Boolean) : []);

/** The overdue filings a project summary names, as form, period and due date. */
function overdueItems(result: Raw): Array<{ form: string; period: string; due: string | undefined; dueIso: string }> {
  if (!Array.isArray(result.overdueList)) return [];
  return result.overdueList.filter(isObject).flatMap((f) => {
    const form = text(f.form);
    return form ? [{ form, period: text(f.period), due: displayDay(f.dueDate), dueIso: text(f.dueDate) }] : [];
  });
}

/**
 * What is open, by name: the blocker, the open steps and the overdue filings (form, period, due
 * date), then "and N more". An older summary with counts only still gives the count line.
 */
function openItems(result: Raw, blocker: string, overdue: number): string[] {
  const items: string[] = [];
  if (blocker && blocker !== 'On track') items.push(clip(blocker, 160)!);
  const steps = stringsOf(result.openSteps);
  const done = count(result.completedSteps);
  const total = count(result.totalSteps);
  const openCount = done !== null && total !== null ? Math.max(total - done, steps.length) : steps.length;
  if (steps.length > 0) {
    const more = openCount > steps.length ? `, and ${openCount - steps.length} more` : '';
    const stepsLine = clip(`${openCount} step${openCount === 1 ? '' : 's'} open: ${steps.join(', ')}${more}`, 160);
    if (stepsLine) items.push(stepsLine);
  }
  const filings = overdueItems(result);
  if (filings.length === 0) {
    if (overdue > 0) items.push(`${overdue} overdue filing${overdue === 1 ? '' : 's'}`);
    return items.slice(0, BRIEF_OPEN_MAX);
  }
  // Leave the last place for "and N more" when not every overdue filing fits.
  const room = BRIEF_OPEN_MAX - items.length;
  const fits = overdue <= room && filings.length >= overdue ? overdue : Math.max(0, room - 1);
  for (const f of filings.slice(0, fits)) items.push(clip(`Overdue: ${f.form}${f.period ? ` for ${f.period}` : ''}, due ${f.due ?? f.dueIso}`, 160)!);
  const rest = overdue - Math.min(fits, filings.length);
  if (rest > 0) items.push(`and ${rest} more overdue filing${rest === 1 ? '' : 's'}`);
  return items.slice(0, BRIEF_OPEN_MAX);
}

/** The overdue filings of one project summary as a deadlines card: at most ten, the title counts them all. */
export function projectOverdueDeadlines(result: unknown, ctx: LinkContext): BlockOf<'deadlines'> | null {
  if (!isObject(result) || 'error' in result) return null;
  const filings = overdueItems(result);
  if (filings.length === 0) return null;
  const total = count(result.overdueFilings) ?? filings.length;
  const href = projectHref(ctx, result.engagementId);
  const rows: ToolRow[] = filings.map((f, i) => ({ keys: [`getProjectSummary#overdue${i + 1}`], title: f.form, sub: f.period || undefined, status: 'Overdue', tone: 'bad', date: f.due, href }));
  return deadlinesBlock(rows, 'Overdue filings', total);
}

function rupees(value: unknown): string {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
  return Number.isFinite(n) ? `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 0 })}` : '—';
}

/** Client budgets, as `listBudgets` returns them. The total arrives formatted; nobody adds it up here. */
export function budgetsTable(result: unknown): BlockOf<'table'> | null {
  const list = listOf(result);
  if (!list || list.rows.length === 0) return null;
  const cell = (value: unknown) => clip(value, 120) ?? '—';
  const rows = list.rows.slice(0, 20).map((row) => [cell(row.company), cell(row.title), cell(row.financialYear), cell(words(row.status)), cell(row.sections), rupees(row.grandTotal)]);
  return compactObject({
    type: 'table' as const,
    title: titleWithTotal('Budgets', rows.length, list.total),
    columns: ['Client', 'Budget', 'Year', 'Status', 'Sections', 'Total'],
    rows,
    numeric: [5],
  });
}
