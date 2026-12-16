import { stateRule } from '@/data/state-rules';
import { cleanObligationParams, planObligations, type ObligationParams } from '@/lib/compliance/obligation-profile';
import { COMPLIANCE_OBLIGATIONS } from '@/lib/compliance/obligations-seed';
import { branchKey, stateKey } from './keys';
import { BRANCH_LEVEL_OBLIGATIONS, GST_OBLIGATIONS, STATE_LEVEL_OBLIGATIONS } from './levels';
import { headOffice } from './validate';
import type { BranchLike, BranchScopeRow } from './types';

/**
 * THE BRANCH SCOPE — which state-wise filings each extra state and each extra branch carries.
 *
 * The head office's state and the head office are the company itself: their filings come from the
 * company's own Scope tab (`engagement_obligations`) and are never copied. Every other state the
 * client has an open branch in is an extra state, and every other open branch an extra branch.
 *
 * With no `branch_scope` row a filing takes its default:
 *  - GST returns: on when the company files them, because a new state needs its own GSTIN.
 *  - Professional tax (monthly): on when the state levies it. The yearly PT return and the labour
 *    welfare fund follow the state's rules too; the yearly return also needs the company to file it.
 *  - Labour registers and the holiday list: on for a branch with staff when the company keeps them.
 * A row switches the filing on (`include`) or off (`exclude`), and may carry settings such as the
 * PT due day. A closed state or branch carries nothing new.
 */
export interface ScopeLine {
  obligationId: string;
  on: boolean;
  defaultOn: boolean;
  /** Where the answer came from: the default rules or a row someone saved. */
  source: 'default' | 'scope';
  /** Why the default is what it is, in words. */
  reason: string;
  params: ObligationParams;
}

export interface ScopeUnit {
  key: string;
  kind: 'state' | 'branch';
  stateCode: string;
  /** The branch id, for a branch unit. */
  branchId: string | null;
  label: string;
  /** The first day the unit's filings start: its earliest branch's opening day, or null. */
  startOn: string | null;
  /** The day its last branch closed, when every branch in it is closed. */
  closedOn: string | null;
  lines: ScopeLine[];
}

export interface ScopeInput {
  branches: readonly BranchLike[];
  scope: readonly BranchScopeRow[];
  /** The obligations the company itself generates under its own profile. */
  companyOn: ReadonlySet<string>;
}

function earliest(dates: Array<string | null | undefined>): string | null {
  const real = dates.filter((d): d is string => Boolean(d)).sort();
  return real[0] ?? null;
}

function latest(dates: Array<string | null | undefined>): string | null {
  const real = dates.filter((d): d is string => Boolean(d)).sort();
  return real[real.length - 1] ?? null;
}

function stateDefault(obligationId: string, stateCode: string, companyOn: ReadonlySet<string>): { on: boolean; reason: string; params: ObligationParams } {
  const rule = stateRule(stateCode);
  const name = rule?.name ?? stateCode;
  if ((GST_OBLIGATIONS as readonly string[]).includes(obligationId)) {
    const on = companyOn.has(obligationId);
    return { on, reason: on ? `${name} needs its own GSTIN, so it files its own returns.` : 'The company does not file this return.', params: {} };
  }
  if (obligationId === 'pt-monthly') {
    const params: ObligationParams = { state: name, ...(rule?.ptDueDay ? { dueDay: rule.ptDueDay } : {}) };
    return { on: Boolean(rule?.pt), reason: rule?.pt ? `${name} levies professional tax.` : `${name} does not levy professional tax.`, params };
  }
  if (obligationId === 'pt-annual') {
    const on = Boolean(rule?.pt) && companyOn.has('pt-annual');
    return { on, reason: on ? `${name} levies professional tax and the company files the yearly return.` : 'Off unless switched on.', params: { state: name } };
  }
  if (obligationId === 'lwf-annual') {
    return { on: Boolean(rule?.lwf), reason: rule?.lwf ? `${name} runs a labour welfare fund.` : `${name} has no labour welfare fund.`, params: { state: name } };
  }
  return { on: false, reason: 'Off unless switched on.', params: {} };
}

function branchDefault(obligationId: string, branch: BranchLike, companyOn: ReadonlySet<string>): { on: boolean; reason: string; params: ObligationParams } {
  const name = stateRule(branch.stateCode)?.name ?? branch.stateCode;
  if (!companyOn.has(obligationId)) return { on: false, reason: 'The company does not keep this.', params: { state: name } };
  if (branch.staffCount === 0) return { on: false, reason: 'No staff work here.', params: { state: name } };
  return { on: true, reason: 'Every place of work with staff keeps its own.', params: { state: name } };
}

function lines(
  key: string,
  ids: readonly string[],
  rows: ReadonlyMap<string, BranchScopeRow>,
  fallback: (id: string) => { on: boolean; reason: string; params: ObligationParams },
): ScopeLine[] {
  return ids.map((obligationId) => {
    const d = fallback(obligationId);
    const row = rows.get(`${key}|${obligationId}`);
    const saved = row ? cleanObligationParams(row.params) : {};
    return {
      obligationId,
      on: row ? row.mode === 'include' : d.on,
      defaultOn: d.on,
      source: row ? 'scope' : 'default',
      reason: d.reason,
      params: { ...d.params, ...saved },
    };
  });
}

/** Every extra state and extra branch with its filings. Empty until a head office is marked. */
export function branchScopeUnits(input: ScopeInput): ScopeUnit[] {
  const head = headOffice(input.branches);
  if (!head) return [];
  const rows = new Map(input.scope.map((r) => [`${r.scopeKey}|${r.obligationId}`, r] as const));
  const homeState = head.stateCode.toUpperCase();
  const units: ScopeUnit[] = [];

  const states = [...new Set(input.branches.map((b) => b.stateCode.toUpperCase()))].filter((s) => s !== homeState).sort();
  for (const code of states) {
    const inState = input.branches.filter((b) => b.stateCode.toUpperCase() === code);
    const allClosed = inState.every((b) => b.closedOn);
    const key = stateKey(code);
    units.push({
      key,
      kind: 'state',
      stateCode: code,
      branchId: null,
      label: stateRule(code)?.name ?? code,
      startOn: earliest(inState.map((b) => b.openedOn)),
      closedOn: allClosed ? latest(inState.map((b) => b.closedOn)) : null,
      lines: lines(key, STATE_LEVEL_OBLIGATIONS, rows, (id) => stateDefault(id, code, input.companyOn)),
    });
  }

  for (const b of input.branches) {
    if (b.isHeadOffice) continue;
    const key = branchKey(b.id);
    units.push({
      key,
      kind: 'branch',
      stateCode: b.stateCode.toUpperCase(),
      branchId: b.id,
      label: b.name,
      startOn: b.openedOn ?? null,
      closedOn: b.closedOn ?? null,
      lines: lines(key, BRANCH_LEVEL_OBLIGATIONS, rows, (id) => branchDefault(id, b, input.companyOn)),
    });
  }
  return units;
}

/** The obligations the company itself generates under its own profile: the source of the defaults. */
export function companyObligationsOn(input: {
  entityLegalForm: Parameters<typeof planObligations>[1]['entityLegalForm'];
  profile?: Parameters<typeof planObligations>[1]['profile'];
  exclude?: (obligationId: string) => boolean;
}): Set<string> {
  return new Set(planObligations(COMPLIANCE_OBLIGATIONS, input).map((p) => p.obligation.id));
}
