import { answerBlockSchema, STAFF_BLOCK_TYPES, type AnswerBlock, type AnswerBlockType, type BlockOf, type BlockTone } from '@/data/ask/blocks';
import type { AskShell } from '@/data/ask/schema';
import { clip, compactObject, type StepState } from './define';
import type { ToolRow } from './rows';

/**
 * TEMPLATES FOR THE RECEIVABLES AND BOARD MEETING READ TOOLS (`src/lib/ask/tools/connectors/`).
 *
 * The no-model path for these tools: a result becomes a block with no model call. Receivables
 * amounts go to a `ledger` card (the ageing buckets as bars), invoice and email lists to
 * `records`, and one meeting's progress to a `checklist`.
 *
 * This file imports only the block contract and `define.ts`, never `rows.ts` values or
 * `hydrate.ts`, so `rows.ts` may spread `OPS_ROW_ADAPTERS` into its own adapters without an
 * import cycle.
 */

export const OPS_TOOL_TEMPLATES: Readonly<Record<string, AnswerBlockType>> = {
  listReceivablesOutstanding: 'ledger',
  listRecentReceipts: 'ledger',
  listOverdueInvoices: 'records',
  listReceivablesFollowUps: 'records',
  getBoardMeeting: 'checklist',
  listBoardMinutesDue: 'records',
  listBoardResolutionsPending: 'records',
};

type Raw = Record<string, unknown>;
type Row = Omit<ToolRow, 'keys'> & { keys?: string[] };
type Adapter = (result: unknown) => { title: string; rows: Row[]; total: number } | null;

const isObject = (value: unknown): value is Raw => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : '');
const num = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);
const joined = (parts: ReadonlyArray<string | undefined | null | false>) => parts.filter(Boolean).join(' · ') || undefined;
const days = (n: number) => `${n} day${n === 1 ? '' : 's'}`;
const appHref = (value: unknown) => {
  const href = text(value);
  return href.startsWith('/app/') && href.length <= 300 ? href : undefined;
};

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-10-20" or an ISO timestamp as "20 Oct 2026", read from the text so no time zone moves it. */
function day(value: unknown): string | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(text(value));
  const month = match ? MONTHS[Number(match[2]) - 1] : undefined;
  return match && month ? `${Number(match[3])} ${month} ${match[1]}` : undefined;
}

function listOf(result: unknown): { rows: Raw[]; total: number } | null {
  if (!isObject(result) || !Array.isArray(result.top)) return null;
  const rows = result.top.filter(isObject);
  return { rows, total: num(result.count) ?? rows.length };
}

function listAdapter(title: string, toRow: (row: Raw) => Row | null): Adapter {
  return (result) => {
    const list = listOf(result);
    if (!list) return null;
    const rows = list.rows.flatMap((row) => {
      const built = toRow(row);
      const keys = [...(built?.keys ?? []), text(row.id), text(row.engagementId)].filter(Boolean);
      return built && built.title ? [{ ...built, keys }] : [];
    });
    return { title, rows, total: list.total };
  };
}

const EMAIL_KIND: Record<string, string> = {
  new_invoice: 'New invoice',
  revised: 'Revised invoice',
  rollup: 'Roll-up',
  digest: 'Weekly digest',
  client_statement: 'Statement',
  payment_received: 'Payment received',
  summary: 'Summary',
  collections: 'Collections',
};

const EMAIL_TONE: Record<string, BlockTone> = { sent: 'ok', failed: 'bad', awaiting: 'warn', sending: 'prog', skipped: 'idle' };

/**
 * Display rows of the list tools, the same shape as `rows.ts` adapters. Wiring them there lets a
 * model-written `records` block name these rows by id.
 */
export const OPS_ROW_ADAPTERS: Record<string, Adapter> = {
  listOverdueInvoices: listAdapter('Overdue invoices', (row) => {
    const late = num(row.daysOverdue) ?? 0;
    return {
      title: joined([text(row.client), text(row.invoiceNo)]) ?? '',
      sub: joined([text(row.amount), `${days(late)} overdue`, day(row.promisedOn) && `promised ${day(row.promisedOn)}`, row.remindersPaused === true && 'reminders paused']),
      status: 'Overdue',
      tone: late > 60 ? 'bad' : 'warn',
      date: day(row.dueDate),
    };
  }),
  listReceivablesFollowUps: listAdapter('Follow-ups sent', (row) => {
    const status = text(row.status);
    return {
      title: text(row.subject) || EMAIL_KIND[text(row.kind)] || 'Email',
      sub: joined([EMAIL_KIND[text(row.kind)], text(row.recipient) && `to ${text(row.recipient)}`, text(row.sheet)]),
      status: status ? status.charAt(0).toUpperCase() + status.slice(1) : undefined,
      tone: EMAIL_TONE[status] ?? 'idle',
      date: day(row.at),
    };
  }),
  listBoardMinutesDue: listAdapter('Minutes due', (row) => ({
    title: joined([text(row.meeting), text(row.company)]) ?? '',
    sub: joined([day(row.date) && `held ${day(row.date)}`, text(row.minutes)]),
    status: row.overdue === true ? 'Overdue' : 'Due',
    tone: row.overdue === true ? 'bad' : 'warn',
    date: day(row.momDue),
    href: appHref(row.href),
  })),
  listBoardResolutionsPending: listAdapter('Resolutions waiting', (row) => ({
    title: text(row.title),
    sub: joined([text(row.company), text(row.meeting), text(row.signed) && `${text(row.signed)} signed`]),
    status: text(row.status) || undefined,
    tone: text(row.status) === 'Draft' ? 'idle' : 'prog',
    date: day(row.date),
    href: appHref(row.href),
  })),
  getBoardMeeting: (result) => {
    if (!isObject(result) || !Array.isArray(result.progress)) return null;
    const rows = result.progress.filter(isObject).map((p) => {
      const state = (['done', 'now', 'next'].includes(text(p.state)) ? text(p.state) : 'next') as StepState;
      return { keys: [text(p.step)], title: text(p.step), state, note: text(p.note) || undefined };
    });
    const heading = joined([text(result.meeting), text(result.company)]);
    return { title: heading ?? 'Meeting', rows: rows.filter((r) => r.title), total: rows.length };
  },
};

const MAX_RECORDS = 12;
const MAX_LEDGER_ROWS = 15;

function recordsBlock(rows: readonly Row[], title: string, total: number): BlockOf<'records'> | null {
  const items = rows.slice(0, MAX_RECORDS).flatMap((row, index) => {
    const itemTitle = clip(row.title, 120);
    const id = clip(row.keys?.[0] ?? `row-${index + 1}`, 80);
    if (!itemTitle || !id) return [];
    return [compactObject({ id, title: itemTitle, sub: clip(row.sub, 160), status: clip(row.status, 32), tone: row.tone, due: clip(row.date, 40), href: row.href })];
  });
  if (items.length === 0) return null;
  return compactObject({ type: 'records' as const, title: clip(title, 80), items, total: total > items.length ? total : undefined });
}

function checklistBlock(rows: readonly Row[], title: string): BlockOf<'checklist'> | null {
  const items = rows.slice(0, 20).flatMap((row) => {
    const label = clip(row.title, 140);
    return label && row.state ? [compactObject({ label, state: row.state, note: clip(row.note, 120) })] : [];
  });
  return items.length > 0 ? compactObject({ type: 'checklist' as const, title: clip(title, 80), items }) : null;
}

/** Open balance per client, with the firm's ageing buckets as bars. */
function outstandingLedger(result: unknown): BlockOf<'ledger'> | null {
  const list = listOf(result);
  if (!list || !isObject(result)) return null;
  const rows = list.rows.slice(0, MAX_LEDGER_ROWS).flatMap((row) => {
    const label = clip(row.client, 120);
    const amount = clip(row.open, 32);
    if (!label || !amount) return [];
    const overdue = num(row.overdueInr) ?? 0;
    const oldest = num(row.oldestDaysOverdue) ?? 0;
    const disputed = num(row.disputedCount) ?? 0;
    const tone: BlockTone = oldest > 60 ? 'bad' : overdue > 0 ? 'warn' : 'ok';
    const sub = joined([
      overdue > 0 ? `${text(row.overdue)} overdue, oldest ${days(oldest)}` : 'Nothing overdue',
      disputed > 0 && `${disputed} disputed`,
    ]);
    return [compactObject({ label, amount, sub: clip(sub, 80), tone })];
  });
  if (rows.length === 0) return null;
  const totals = isObject(result.totals) ? result.totals : null;
  const buckets = totals && Array.isArray(totals.buckets)
    ? totals.buckets.filter(isObject).flatMap((b) => {
        const label = clip(b.label, 24);
        const amount = clip(b.amount, 32);
        const value = num(b.inr);
        return label && amount && value !== null && value >= 0 ? [{ label, amount, value }] : [];
      })
    : [];
  const totalAmount = totals ? clip(totals.open, 32) : undefined;
  const title = list.total > rows.length ? `Outstanding by client (top ${rows.length} of ${list.total})` : 'Outstanding by client';
  return compactObject({
    type: 'ledger' as const,
    title: clip(title, 80),
    rows,
    total: totalAmount ? { label: 'Total open', amount: totalAmount } : undefined,
    buckets: buckets.length >= 2 ? buckets.slice(0, 8) : undefined,
  });
}

/** Receipts of the period, newest first, with the period total. */
function receiptsLedger(result: unknown): BlockOf<'ledger'> | null {
  const list = listOf(result);
  if (!list || !isObject(result)) return null;
  const rows = list.rows.slice(0, MAX_LEDGER_ROWS).flatMap((row) => {
    const label = clip(joined([text(row.client), text(row.invoiceNo)]), 120);
    const amount = clip(row.paid, 32);
    if (!label || !amount) return [];
    return [compactObject({ label, amount, sub: clip(joined([day(row.paidOn), text(row.paidVia)]), 80), tone: 'ok' as const })];
  });
  if (rows.length === 0) return null;
  const totalAmount = clip(result.total, 32);
  const from = day(result.from);
  return compactObject({
    type: 'ledger' as const,
    title: clip(from ? `Received since ${from}` : 'Recent receipts', 80),
    rows,
    total: totalAmount ? { label: `${list.total} received`, amount: totalAmount } : undefined,
  });
}

function build(type: AnswerBlockType, toolName: string, result: unknown): AnswerBlock | null {
  if (toolName === 'listReceivablesOutstanding') return outstandingLedger(result);
  if (toolName === 'listRecentReceipts') return receiptsLedger(result);
  const adapter = OPS_ROW_ADAPTERS[toolName];
  const list = adapter ? adapter(result) : null;
  if (!list || list.rows.length === 0) return null;
  if (type === 'checklist') return checklistBlock(list.rows, list.title);
  if (type === 'records') return recordsBlock(list.rows, list.title, list.total);
  return null;
}

/**
 * The blocks for one receivables or board tool result, or null when the tool is not one of these,
 * the shell is the client portal, the tool returned an error, or there is nothing to draw.
 */
export function blocksFromOpsToolResult(toolName: string, _input: Record<string, unknown>, result: unknown, shell: AskShell): AnswerBlock[] | null {
  const type = OPS_TOOL_TEMPLATES[toolName];
  // Staff tools only: a client answer never carries a receivables or board card from these reads.
  if (!type || shell === 'client' || !STAFF_BLOCK_TYPES.includes(type)) return null;
  if (isObject(result) && 'error' in result) return null;
  const block = build(type, toolName, result);
  const checked = block ? answerBlockSchema.safeParse(block) : null;
  return checked?.success ? [checked.data] : null;
}
