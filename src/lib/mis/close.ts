import { partyKey } from './clients';
import { HEAD_TYPE_LABEL, paise, type ClientRow, type HeadTotal, type LateItem, type MisLateEntries, type MisReportState, type MisSnapshot, type OhAllocation, type Statement } from './model';
import { clientRows, orgPnl } from './sections';
import { statementFromHeads } from './statement/compute';
import type { MisYtd } from './ytd';

/**
 * MIS — the month close (owner, 7 Dec 2026). Pure.
 *
 *  - Month M's data may change until 11:59 pm IST on the 5th of M+1 (`closesAt`). Until then every
 *    export (PDF, Excel, email, share link) draws the month as it stands: a "draft" while M runs and
 *    "open" from the 1st to the 5th. No Update click is needed.
 *  - At the close the month freezes as it stood. The dashboard keeps showing the live figures.
 *  - Anything that changes M after the close is a late entry (`diffLate`): the closed report against
 *    the live month, per P&L head and per client. Late entries appear in M+1's exports as "Late
 *    entries for M". A lead may ask an admin to approve chosen items into M's own report
 *    (`applyLate`); an approved item leaves M+1's late section, so nothing counts twice.
 *  - The rule starts with December 2026 (`FIRST_CLOSED_MONTH`); earlier months keep the versions.
 */

/** The day of the next month on which a month closes, at 11:59 pm IST. */
export const CLOSE_DAY = 5;
/** The first month the close applies to (owner, 7 Dec 2026: start with December 2026). */
export const FIRST_CLOSED_MONTH = '2026-12';
/** A change smaller than this (rupees) is rounding, not a late entry. */
export const LATE_MIN = 0.5;

const IST_MS = 330 * 60_000;

function parts(month: string): [number, number] {
  const [y, m] = month.split('-').map(Number);
  return [y, m];
}

export function nextMonthKey(month: string): string {
  const [y, m] = parts(month);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}

export function prevMonthKey(month: string): string {
  const [y, m] = parts(month);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}

/** True when the month close applies to `month`. */
export function closeRuleApplies(month: string): boolean {
  return /^\d{4}-\d{2}$/.test(month) && month >= FIRST_CLOSED_MONTH;
}

/** 11:59:59.999 pm IST on the 5th of the next month. */
export function closesAt(month: string): Date {
  const [y, m] = parts(month);
  // Month index `m` (0-based) is the next month.
  return new Date(Date.UTC(y, m, CLOSE_DAY, 23, 59, 59, 999) - IST_MS);
}

/** Midnight IST on the 1st of the next month: the month has ended. */
export function monthEndsAt(month: string): Date {
  const [y, m] = parts(month);
  return new Date(Date.UTC(y, m, 1) - IST_MS);
}

/** Where the month stands now, or null when the rule does not apply to it. */
export function reportState(month: string, now: Date = new Date()): MisReportState | null {
  if (!closeRuleApplies(month)) return null;
  if (now < monthEndsAt(month)) return 'draft';
  if (now <= closesAt(month)) return 'open';
  return 'closed';
}

/** "5 Jan 2027", the close date as people say it. */
export function closeDayLabel(month: string): string {
  return new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(closesAt(month));
}

/* ------------------------------------------------------------------------------------------ */
/* Late entries                                                                                */
/* ------------------------------------------------------------------------------------------ */

const clientKey = (r: ClientRow) => partyKey(r.customer) || r.customer.toLowerCase();
const changed = (a: number, b: number) => Math.abs(b - a) >= LATE_MIN;

/**
 * The closed report against the live month: one item per P&L head and per client figure that moved.
 * Heads come in the live statement's order, then clients by name. "Not in MIS" heads are skipped.
 */
export function diffLate(closed: MisSnapshot, live: MisSnapshot): LateItem[] {
  const items: LateItem[] = [];
  const before = new Map(closed.statement.heads.map((h) => [h.headId, h]));
  const after = new Map(live.statement.heads.map((h) => [h.headId, h]));
  const ids = [...live.statement.heads.map((h) => h.headId), ...closed.statement.heads.map((h) => h.headId).filter((id) => !after.has(id))];
  for (const id of ids) {
    const h = (after.get(id) ?? before.get(id))!;
    if (h.type === 'not_in_mis') continue;
    const b = before.get(id)?.amount ?? 0;
    const a = after.get(id)?.amount ?? 0;
    if (!changed(b, a)) continue;
    items.push({ key: `head:${id}`, kind: 'head', label: h.name, group: HEAD_TYPE_LABEL[h.type], before: b, after: a, change: paise(a - b), head: { type: h.type, serviceLineId: h.serviceLineId } });
  }

  const was = new Map(clientRows(closed).map((r) => [clientKey(r), r]));
  const now = new Map(clientRows(live).map((r) => [clientKey(r), r]));
  const keys = [...new Set([...now.keys(), ...was.keys()])].sort((x, y) => (now.get(x) ?? was.get(x))!.customer.localeCompare((now.get(y) ?? was.get(y))!.customer));
  for (const k of keys) {
    const name = (now.get(k) ?? was.get(k))!.customer;
    const pairs: Array<['client_revenue' | 'client_cost', string, number | null | undefined, number | null | undefined]> = [
      ['client_revenue', 'Client revenue', was.get(k)?.revenue, now.get(k)?.revenue],
      ['client_cost', 'Client staff cost', was.get(k)?.cost, now.get(k)?.cost],
    ];
    for (const [kind, group, b0, a0] of pairs) {
      const b = b0 ?? 0;
      const a = a0 ?? 0;
      if ((b0 == null && a0 == null) || !changed(b, a)) continue;
      items.push({ key: `${kind}:${k}`, kind, label: name, group, before: b, after: a, change: paise(a - b) });
    }
  }
  return items;
}

/** Each revenue line's share of the corporate pool, read back from a statement. */
function allocationOf(s: Statement): OhAllocation {
  const out: OhAllocation = {};
  for (const l of s.lines) out[l.serviceLineId] = s.corporateOverheads ? l.allocatedOverheads / s.corporateOverheads : 0;
  return out;
}

/** The YTD moved by one month's change from `before` to `after`. */
function shiftYtd(ytd: MisYtd, before: Statement, after: Statement, rowsBefore: ClientRow[], rowsAfter: ClientRow[]): MisYtd {
  const pb = orgPnl(before);
  const pa = orgPnl(after);
  const pnl = { ...ytd.pnl };
  for (const k of Object.keys(pnl) as Array<keyof typeof pnl>) pnl[k] = paise(pnl[k] + pa[k] - pb[k]);

  const heads = new Map(ytd.heads.map((h) => [h.headId, { ...h }]));
  const delta = new Map<string, HeadTotal & { d: number }>();
  for (const h of after.heads) delta.set(h.headId, { ...h, d: h.amount });
  for (const h of before.heads) {
    const cur = delta.get(h.headId);
    if (cur) cur.d -= h.amount;
    else delta.set(h.headId, { ...h, d: -h.amount });
  }
  for (const [id, h] of delta) {
    if ((h.type !== 'direct' && h.type !== 'overhead') || !h.d) continue;
    const cur = heads.get(id);
    if (cur) cur.amount = paise(cur.amount + h.d);
    else heads.set(id, { headId: id, name: h.name, type: h.type, serviceLineId: h.serviceLineId, amount: paise(h.d) });
  }

  const lines = new Map(ytd.lines.map((l) => [l.serviceLineId, { ...l }]));
  const fields = ['revenue', 'direct', 'directOverheads', 'allocatedOverheads', 'ebitda'] as const;
  const lb = new Map(before.lines.map((l) => [l.serviceLineId, l]));
  for (const l of after.lines) {
    const b = lb.get(l.serviceLineId);
    const cur = lines.get(l.serviceLineId) ?? { ...l, revenue: 0, direct: 0, directOverheads: 0, allocatedOverheads: 0, ebitda: 0 };
    for (const f of fields) cur[f] = paise(cur[f] + l[f] - (b?.[f] ?? 0));
    cur.ebitdaPct = cur.revenue ? cur.ebitda / cur.revenue : null;
    lines.set(l.serviceLineId, cur);
  }

  const clients = new Map(ytd.clients.map((r) => [clientKey(r), { ...r }]));
  const cb = new Map(rowsBefore.map((r) => [clientKey(r), r]));
  const ca = new Map(rowsAfter.map((r) => [clientKey(r), r]));
  for (const k of new Set([...cb.keys(), ...ca.keys()])) {
    const b = cb.get(k);
    const a = ca.get(k);
    const dRev = (a?.revenue ?? 0) - (b?.revenue ?? 0);
    const dCost = (a?.cost ?? 0) - (b?.cost ?? 0);
    if (!dRev && !dCost) continue;
    const cur = clients.get(k) ?? { customer: (a ?? b)!.customer, revenue: null, hours: null, cost: null, margin: null };
    if (dRev) cur.revenue = paise((cur.revenue ?? 0) + dRev);
    if (dCost) cur.cost = paise((cur.cost ?? 0) + dCost);
    cur.margin = cur.revenue === null ? null : paise(cur.revenue - (cur.cost ?? 0));
    clients.set(k, cur);
  }

  return {
    ...ytd,
    pnl,
    ebitdaPct: pnl.revenue ? pnl.ebitda / pnl.revenue : null,
    unallocatedOverheads: paise(ytd.unallocatedOverheads + after.unallocatedOverheads - before.unallocatedOverheads),
    heads: [...heads.values()],
    lines: [...lines.values()],
    clients: [...clients.values()],
  };
}

/**
 * The closed report with approved late items folded in: the heads take their new amounts and the
 * statement, the headline figures, the client rows and the YTD follow. The rest stays as closed.
 */
export function applyLate(closed: MisSnapshot, items: LateItem[]): MisSnapshot {
  if (!items.length) return closed;
  const byHead = new Map(items.filter((i) => i.kind === 'head').map((i) => [i.key.slice('head:'.length), i]));
  let statement = closed.statement;
  if (byHead.size) {
    const heads: HeadTotal[] = closed.statement.heads.map((h) => (byHead.has(h.headId) ? { ...h, amount: byHead.get(h.headId)!.after } : h));
    for (const [id, i] of byHead) if (!heads.some((h) => h.headId === id) && i.head) heads.push({ headId: id, name: i.label, type: i.head.type, serviceLineId: i.head.serviceLineId, amount: i.after });
    statement = statementFromHeads(heads, closed.serviceLines, allocationOf(closed.statement), closed.statement.unmapped);
  }

  const rowsBefore = clientRows(closed);
  let clients = closed.clients ?? null;
  const clientItems = items.filter((i) => i.kind !== 'head');
  if (clientItems.length) {
    const rows = rowsBefore.map((r) => ({ ...r }));
    for (const i of clientItems) {
      const key = i.key.slice(i.key.indexOf(':') + 1);
      let row = rows.find((r) => clientKey(r) === key);
      if (!row) {
        row = { customer: i.label, revenue: null, hours: null, cost: null, margin: null };
        rows.push(row);
      }
      if (i.kind === 'client_revenue') row.revenue = i.after;
      else row.cost = i.after;
      row.margin = row.revenue !== null && row.cost !== null ? paise(row.revenue - row.cost) : null;
    }
    const revenue = clients?.source ? paise(rows.reduce((s, r) => s + (r.revenue ?? 0), 0)) : (clients?.revenue ?? null);
    clients = { source: clients?.source ?? null, revenue, rows };
  }
  const merged: MisSnapshot = {
    ...closed,
    statement,
    clients,
    kpis: { revenue: statement.revenue, ebitda: statement.ebitda, ebitdaPct: statement.ebitdaPct, pat: statement.pat, cashClosing: statement.cashClosing, previous: closed.kpis.previous },
  };
  if (closed.ytd) merged.ytd = shiftYtd(closed.ytd, closed.statement, statement, rowsBefore, clientRows(merged));
  return merged;
}

/** The "Late entries for <month>" block: the items and their net effect on EBITDA and PAT. */
export function lateEntriesOf(month: string, closedAt: Date, base: MisSnapshot, items: LateItem[]): MisLateEntries {
  const heads = items.filter((i) => i.kind === 'head');
  const after = heads.length ? applyLate(base, heads).statement : base.statement;
  return { month, closedAt: closedAt.toISOString(), items, ebitda: paise(after.ebitda - base.statement.ebitda), pat: paise(after.pat - base.statement.pat) };
}

/** The report's status line in the exports: "Draft", "Open until 5 Jan 2027" or "Closed on 5 Jan 2027". */
export function reportStatusLabel(month: string, report: MisSnapshot['report']): string | null {
  if (!report) return null;
  if (report.state === 'draft') return 'Draft · figures may still change';
  if (report.state === 'open') return `Open until ${closeDayLabel(month)}`;
  const approved = report.approved ? ` · ${report.approved} late ${report.approved === 1 ? 'entry' : 'entries'} approved in` : '';
  return `Closed on ${closeDayLabel(month)}${approved}`;
}

/** "Late entries for December 2026". */
export function lateEntriesTitle(month: string): string {
  const [y, m] = parts(month);
  const name = new Intl.DateTimeFormat('en-IN', { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, 1)));
  return `Late entries for ${name} ${y}`;
}

/** The one line under the late entries table. */
export function lateEntriesNote(late: MisLateEntries): string {
  return `Entered after ${closeDayLabel(late.month)}, when ${lateEntriesTitle(late.month).slice('Late entries for '.length)} closed. Shown here as prior-period items; that month's own report is unchanged.`;
}
